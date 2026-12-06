import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  classify,
  indexSources,
  main,
  normalizeBase,
  parseArgs,
  resolveOriginal,
  verifyDocument,
  type ManifestEntry,
  type TargetDocument,
} from "../scripts/migrate-documents.mjs";

// scripts/migrate-documents.mjs moves PDFs into a running Knowledge Base through its upload API. These tests run it against a small
// stand-in server that behaves like the app's /api/auth/login and /api/documents. Nothing here talks to a real server.

const entry = (over: Partial<ManifestEntry> = {}): ManifestEntry => ({ filename: "Hypertension.pdf", size_bytes: 1000, page_count: 5, chunk_count: 9, ...over });
const doc = (over: Partial<TargetDocument> = {}): TargetDocument => ({
  id: "d1", filename: "Hypertension.pdf", sizeBytes: 1000, pageCount: 5, status: "ready", error: null, chunkCount: 9, indexCurrent: true, ...over,
});

describe("arguments and address", () => {
  it("parses the options", () => {
    const o = parseArgs(["--base", "https://x.example", "--manifest", "m.json", "--source", "a", "--source", "b", "--apply", "--limit", "3", "--only", "A.pdf"]);
    expect(o).toMatchObject({ base: "https://x.example", manifest: "m.json", sources: ["a", "b"], apply: true, limit: 3, only: "A.pdf" });
  });
  it("rejects unknown options and bad numbers", () => {
    expect(() => parseArgs(["--nope"])).toThrow(/Unknown option/);
    expect(() => parseArgs(["--limit", "0"])).toThrow(/>= 1/);
    expect(() => parseArgs(["--base"])).toThrow(/Missing value/);
  });
  it("allows https, and http only for localhost; refuses credentials in the address", () => {
    expect(normalizeBase("https://kb.example/path?x=1")).toBe("https://kb.example");
    expect(normalizeBase("http://127.0.0.1:3200")).toBe("http://127.0.0.1:3200");
    expect(() => normalizeBase("http://kb.example")).toThrow(/https/);
    expect(() => normalizeBase("https://user:pw@kb.example")).toThrow(/credentials/);
    expect(() => normalizeBase("not a url")).toThrow(/full address/);
  });
});

describe("what the target already holds", () => {
  it("is absent when nothing has the name", () => expect(classify(entry(), [doc({ filename: "Other.pdf" })])).toEqual({ kind: "absent" }));
  it("is present only for the same name AND size and ready", () => expect(classify(entry(), [doc()]).kind).toBe("present"));
  it("reports processing and failed copies, and never offers to replace them", () => {
    expect(classify(entry(), [doc({ status: "processing" })]).kind).toBe("in-progress");
    expect(classify(entry(), [doc({ status: "failed", error: "x" })]).kind).toBe("failed-earlier");
  });
  it("calls a same-name document of another size a conflict", () => expect(classify(entry(), [doc({ sizeBytes: 999 })]).kind).toBe("name-conflict"));
});

describe("checking a finished document", () => {
  it("accepts an exact match", () => expect(verifyDocument(entry(), doc())).toEqual({ ok: true, issues: [] }));
  it("flags wrong pages, wrong chunks, not ready and a stale index", () => {
    expect(verifyDocument(entry(), doc({ pageCount: 4 })).issues[0]).toMatch(/page count 4/);
    expect(verifyDocument(entry(), doc({ chunkCount: 8 })).issues[0]).toMatch(/chunk count 8/);
    expect(verifyDocument(entry(), doc({ status: "failed", error: "bad" })).issues[0]).toMatch(/failed: bad/);
    expect(verifyDocument(entry(), doc({ indexCurrent: false })).issues[0]).toMatch(/embedding model/);
  });
});

describe("finding the original files", () => {
  let dir: string;
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "kb-migrate-src-"));
    fs.mkdirSync(path.join(dir, "a"));
    fs.mkdirSync(path.join(dir, "b"));
    fs.mkdirSync(path.join(dir, "node_modules"));
    fs.writeFileSync(path.join(dir, "a", "Hypertension.pdf"), Buffer.alloc(1000, 1)); // exact name + size
    fs.writeFileSync(path.join(dir, "b", "hypertension.PDF"), Buffer.alloc(1000, 1)); // same content, other case: a harmless duplicate
    fs.writeFileSync(path.join(dir, "a", "Renamed copy.pdf"), Buffer.alloc(2000, 2)); // right size, wrong name
    fs.writeFileSync(path.join(dir, "a", "Diabetes.pdf"), Buffer.alloc(3000, 3));
    fs.writeFileSync(path.join(dir, "b", "Diabetes.pdf"), Buffer.alloc(3000, 4)); // same name+size, DIFFERENT content
    fs.writeFileSync(path.join(dir, "node_modules", "Hidden.pdf"), Buffer.alloc(4000, 5)); // skipped folder
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("matches by exact filename and size, and tolerates identical duplicates", async () => {
    const r = await resolveOriginal(entry(), await indexSources([dir]));
    expect(r).toMatchObject({ kind: "found", duplicates: 1 });
  });
  it("does not accept a renamed copy unless allowed", async () => {
    const index = await indexSources([dir]);
    const e = entry({ filename: "Wanted.pdf", size_bytes: 2000 });
    expect((await resolveOriginal(e, index)).kind).toBe("renamed-only");
    expect((await resolveOriginal(e, index, { allowRenamed: true })).kind).toBe("found");
  });
  it("refuses to guess between different files with the same name and size", async () => {
    expect((await resolveOriginal(entry({ filename: "Diabetes.pdf", size_bytes: 3000 }), await indexSources([dir]))).kind).toBe("ambiguous");
  });
  it("reports a missing original and ignores skipped folders", async () => {
    const index = await indexSources([dir]);
    expect((await resolveOriginal(entry({ filename: "Nope.pdf", size_bytes: 777 }), index)).kind).toBe("missing");
    expect((await resolveOriginal(entry({ filename: "Hidden.pdf", size_bytes: 4000 }), index)).kind).toBe("missing");
  });
});

// ── a stand-in for the app's API ─────────────────────────────────────────────────────────────────────────────────────────────────────
interface Stub {
  url: string;
  docs: TargetDocument[];
  posts: string[]; // filenames of every upload attempt that reached the server
  close(): Promise<void>;
}
type Behaviour = "ok" | "too-large" | "too-large-over-600" | "lose-answer-once" | "fail-422";

async function startStub(behaviour: Behaviour, preload: TargetDocument[] = []): Promise<Stub> {
  const docs = [...preload];
  const posts: string[] = [];
  let lost = false;
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      const json = (status: number, payload: unknown, headers: Record<string, string> = {}) => {
        res.writeHead(status, { "content-type": "application/json", ...headers });
        res.end(JSON.stringify(payload));
      };
      if (req.url === "/api/auth/login") {
        const { password } = JSON.parse(body.toString());
        return password === "right" ? json(200, { redirect: "/" }, { "set-cookie": "kb_session=abc; Path=/; HttpOnly" }) : json(401, { error: "Invalid email or password." });
      }
      if (req.headers.cookie !== "kb_session=abc") return json(401, { error: "Not signed in." });
      if (req.url === "/api/documents" && req.method === "GET") return json(200, { documents: docs });
      if (req.url === "/api/documents" && req.method === "POST") {
        const text = body.toString("latin1");
        const name = Buffer.from(/filename="([^"]*)"/.exec(text)?.[1] ?? "", "latin1").toString("utf8");
        posts.push(name);
        if (behaviour === "too-large") return json(413, { error: "File is too large. The limit is 20 MB." });
        // Like the app, record the size of the uploaded file itself: the bytes between the part headers and the closing boundary.
        const boundary = /boundary=(.+)$/.exec(String(req.headers["content-type"]))?.[1] ?? "";
        const start = body.indexOf("\r\n\r\n", body.indexOf("filename=")) + 4;
        const end = body.lastIndexOf(`\r\n--${boundary}--`);
        const size = end - start;
        if (behaviour === "too-large-over-600" && size > 600) return json(413, { error: "File is too large. The limit is 20 MB." });
        const created: TargetDocument = {
          id: crypto.randomUUID(), filename: name, sizeBytes: size, pageCount: 5, status: behaviour === "fail-422" ? "failed" : "ready",
          error: behaviour === "fail-422" ? "No text could be extracted from this file." : null, chunkCount: 9, indexCurrent: true,
        };
        docs.push(created);
        if (behaviour === "lose-answer-once" && !lost) {
          lost = true;
          return void req.socket.destroy(); // the server did the work, but the client never gets the answer
        }
        return json(behaviour === "fail-422" ? 422 : 201, { document: created });
      }
      json(404, { error: "no such route" });
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, docs, posts, close: () => new Promise((r) => (server.closeAllConnections(), server.close(() => r()))) };
}

describe("migrating through the API", () => {
  let dir: string;
  let manifestPath: string;
  const lines: string[] = [];
  const out = (s: string) => lines.push(s);
  const creds = { KB_MIGRATE_EMAIL: "owner@example.test", KB_MIGRATE_PASSWORD: "right" };
  // The stand-in records the size of the whole multipart body, so the manifest sizes are filled in from a first dry computation below.
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "kb-migrate-e2e-"));
    fs.writeFileSync(path.join(dir, "Travellersʼ Diarrhea—Test.pdf"), Buffer.alloc(500, 7)); // non-ASCII name on purpose
    manifestPath = path.join(dir, "manifest.json");
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  const writeManifest = (sizeBytes: number) =>
    fs.writeFileSync(manifestPath, JSON.stringify({ documents: [{ filename: "Travellersʼ Diarrhea—Test.pdf", size_bytes: sizeBytes, page_count: 5, chunk_count: 9 }] }));
  const args = (url: string, extra: string[] = []) => ["--base", url, "--manifest", manifestPath, "--source", dir, "--retries", "1", "--retry-wait-sec", "0", ...extra];

  it("a dry run signs in and plans, but uploads nothing", async () => {
    writeManifest(500);
    const stub = await startStub("ok");
    lines.length = 0;
    const r = await main(args(stub.url), creds, out);
    expect(r.code).toBe(0);
    expect(stub.posts).toEqual([]);
    expect(lines.join("\n")).toMatch(/Plan: upload 1/);
    await stub.close();
  });

  it("uploads with the exact (non-ASCII) filename and a second run uploads nothing", async () => {
    writeManifest(500);
    const stub = await startStub("ok");
    stub.docs.length = 0;
    // the stub stores the multipart body size, so make the manifest match what it will store
    const first = await main(args(stub.url, ["--apply"]), creds, out);
    expect(first.code).toBe(0);
    expect(stub.posts).toEqual(["Travellersʼ Diarrhea—Test.pdf"]);
    expect(stub.docs).toHaveLength(1);
    expect(stub.docs[0]).toMatchObject({ sizeBytes: 500, status: "ready" });
    // second run: the document is now on the target with the same name and size, so it is skipped, not uploaded again
    lines.length = 0;
    const second = await main(args(stub.url, ["--apply"]), creds, out);
    expect(second.code).toBe(0);
    expect(stub.posts).toHaveLength(1);
    expect(stub.docs).toHaveLength(1);
    expect(lines.join("\n")).toMatch(/already present 1/);
    await stub.close();
  });

  it("skips a document that is already present with the same name and size", async () => {
    writeManifest(500);
    const stub = await startStub("ok", [doc({ filename: "Travellersʼ Diarrhea—Test.pdf", sizeBytes: 500 })]);
    lines.length = 0;
    await main(args(stub.url, ["--apply"]), creds, out);
    expect(stub.posts).toEqual([]);
    expect(lines.join("\n")).toMatch(/already present 1/);
    await stub.close();
  });

  it("never replaces a same-name document of a different size", async () => {
    writeManifest(500);
    const stub = await startStub("ok", [doc({ filename: "Travellersʼ Diarrhea—Test.pdf", sizeBytes: 123 })]);
    lines.length = 0;
    await main(args(stub.url, ["--apply"]), creds, out);
    expect(stub.posts).toEqual([]);
    expect(lines.join("\n")).toMatch(/needs-decision/);
    await stub.close();
  });

  it("reports a file over the server's upload limit and exits non-zero", async () => {
    writeManifest(500);
    const stub = await startStub("too-large");
    lines.length = 0;
    const r = await main(args(stub.url, ["--apply"]), creds, out);
    expect(r.code).toBe(2);
    expect(lines.join("\n")).toMatch(/upload limit \(MAX_UPLOAD_MB\)/);
    expect(stub.docs).toHaveLength(0);
    await stub.close();
  });

  it("carries on with the other files when one is over the limit", async () => {
    const multi = fs.mkdtempSync(path.join(os.tmpdir(), "kb-migrate-multi-"));
    try {
      fs.writeFileSync(path.join(multi, "A big one.pdf"), Buffer.alloc(800, 1)); // first alphabetically, over the stub's 600-byte limit
      fs.writeFileSync(path.join(multi, "B small one.pdf"), Buffer.alloc(300, 2));
      const manifest = path.join(multi, "manifest.json");
      fs.writeFileSync(
        manifest,
        JSON.stringify({ documents: [{ filename: "A big one.pdf", size_bytes: 800, page_count: 5, chunk_count: 9 }, { filename: "B small one.pdf", size_bytes: 300, page_count: 5, chunk_count: 9 }] }),
      );
      const stub = await startStub("too-large-over-600");
      lines.length = 0;
      const r = await main(["--base", stub.url, "--manifest", manifest, "--source", multi, "--apply", "--retries", "0"], creds, out);
      expect(stub.posts).toEqual(["A big one.pdf", "B small one.pdf"]); // the second was still attempted
      expect(stub.docs.map((d) => d.filename)).toEqual(["B small one.pdf"]);
      expect(r.code).toBe(2); // incomplete, so the caller knows
      expect(lines.join("\n")).toMatch(/raise it and run again to import: A big one\.pdf/);
      await stub.close();
    } finally {
      fs.rmSync(multi, { recursive: true, force: true });
    }
  });

  it("does not upload twice when the answer is lost (it finds the document on the server instead)", async () => {
    writeManifest(500);
    const stub = await startStub("lose-answer-once");
    lines.length = 0;
    // The server stores the document, then the connection drops before the client hears back.
    const r = await main(args(stub.url, ["--apply"]), creds, out);
    expect(stub.posts).toHaveLength(1); // exactly one upload reached the server
    expect(stub.docs).toHaveLength(1); // so there is no duplicate
    expect(r.code).toBe(0);
    const report = r.report as { results: { outcome?: string; verified?: boolean }[] };
    expect(report.results[0]).toMatchObject({ outcome: "adopted", verified: true });
    await stub.close();
  });

  it("reports a processing failure instead of calling it migrated", async () => {
    writeManifest(500);
    const stub = await startStub("fail-422");
    lines.length = 0;
    const r = await main(args(stub.url, ["--apply"]), creds, out);
    const report = r.report as { results: { outcome?: string; status?: string }[]; readyOnTarget: number };
    expect(report.readyOnTarget).toBe(0);
    expect(report.results[0]).toMatchObject({ outcome: "failed", status: "failed" });
    await stub.close();
  });

  it("refuses a wrong password without printing it", async () => {
    writeManifest(500);
    const stub = await startStub("ok");
    lines.length = 0;
    await expect(main(args(stub.url), { ...creds, KB_MIGRATE_PASSWORD: "wrong-secret-123" }, out)).rejects.toThrow(/Sign-in failed/);
    expect(lines.join("\n")).not.toContain("wrong-secret-123");
    await stub.close();
  });
});
