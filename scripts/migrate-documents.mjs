#!/usr/bin/env node
// Migrates PDF documents into a running Knowledge Base through its normal, supported API (POST /api/documents), so records, chunks,
// embeddings and the search index are created exactly as for an upload in the browser. It never touches the server's database.
//
//   node scripts/migrate-documents.mjs --base https://your-app.example --manifest manifest.json --source "D:/pdfs" [--source ...]
//        [--apply] [--limit 5] [--only "Hypertension.pdf"] [--allow-renamed] [--retries 2] [--timeout-min 45]
//        [--report report.json] [--ask-check "question" --ask-doc "Hypertension.pdf"]
//
// Safe by default: without --apply it only signs in, lists the target's documents and prints the plan (read-only).
// Credentials: the owner's email and password come from KB_MIGRATE_EMAIL / KB_MIGRATE_PASSWORD, or are typed at a prompt (the password is
// not echoed). They are used for one sign-in, are never printed, written to the report or logged, and the session cookie stays in memory.
//
// Safety rules built in:
//   - Duplicates: a document is uploaded only if the target has no document with the same filename. Same name + same size and `ready` = already
//     present (skipped). Same name but a different size = conflict (reported, never uploaded or replaced). Nothing is ever deleted or replaced.
//   - Originals: a file is used only if its filename AND exact byte size match the manifest (a renamed copy needs --allow-renamed). Several
//     different files matching one entry = ambiguous (reported, not uploaded). A missing original is reported as missing, never faked.
//   - One file at a time. If an answer is lost (timeout, reset, 5xx), it first re-reads the document list: if the document exists it waits
//     for it to finish instead of uploading it again, so a retry can never create a duplicate.
//   - After each upload, the result is checked against the manifest: status ready, same page count, same chunk count.
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import readline from "node:readline";
import { pathToFileURL } from "node:url";

const SKIP_DIRS = new Set(["node_modules", ".git", "$RECYCLE.BIN", "System Volume Information"]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function parseArgs(argv) {
  const o = {
    base: null, manifest: null, sources: [], apply: false, limit: Infinity, only: null, allowRenamed: false,
    retries: 2, timeoutMin: 45, retryWaitSec: 3, report: null, askCheck: null, askDoc: null, help: false,
  };
  const num = (flag, v, min) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < min) throw new Error(`${flag} must be a number >= ${min}`);
    return n;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${a}`);
      return argv[++i];
    };
    if (a === "--base") o.base = next();
    else if (a === "--manifest") o.manifest = next();
    else if (a === "--source") o.sources.push(next());
    else if (a === "--apply") o.apply = true;
    else if (a === "--limit") o.limit = Math.floor(num(a, next(), 1));
    else if (a === "--only") o.only = next();
    else if (a === "--allow-renamed") o.allowRenamed = true;
    else if (a === "--retries") o.retries = Math.floor(num(a, next(), 0));
    else if (a === "--timeout-min") o.timeoutMin = num(a, next(), 1);
    else if (a === "--retry-wait-sec") o.retryWaitSec = num(a, next(), 0);
    else if (a === "--report") o.report = next();
    else if (a === "--ask-check") o.askCheck = next();
    else if (a === "--ask-doc") o.askDoc = next();
    else if (a === "-h" || a === "--help") o.help = true;
    else throw new Error(`Unknown option ${a}`);
  }
  return o;
}

/** https only (plain http is allowed just for localhost) and no credentials in the address. Returns the origin. */
export function normalizeBase(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new Error("--base must be a full address such as https://your-app.example");
  }
  if (u.username || u.password) throw new Error("Do not put credentials in the address.");
  const local = u.hostname === "127.0.0.1" || u.hostname === "localhost" || u.hostname === "[::1]";
  if (u.protocol !== "https:" && !(local && u.protocol === "http:")) throw new Error("Use an https:// address (http:// is only allowed for localhost).");
  return u.origin;
}

/** Walks the source folders once and indexes every PDF by its exact byte size. */
export async function indexSources(dirs) {
  const bySize = new Map();
  const walk = async (dir) => {
    let entries;
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) await walk(p);
      } else if (e.isFile() && /\.pdf$/i.test(e.name)) {
        const { size } = await fs.promises.stat(p);
        (bySize.get(size) ?? bySize.set(size, []).get(size)).push(p);
      }
    }
  };
  for (const d of dirs) await walk(d);
  return bySize;
}

function sha256File(p) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash("sha256");
    fs.createReadStream(p).on("data", (c) => h.update(c)).on("end", () => resolve(h.digest("hex"))).on("error", reject);
  });
}

/** Finds the original file for a manifest entry: exact filename (any case) and exact size. */
export async function resolveOriginal(entry, index, { allowRenamed = false } = {}) {
  const sameSize = index.get(entry.size_bytes) ?? [];
  const exact = sameSize.filter((p) => path.basename(p).toLowerCase() === entry.filename.toLowerCase());
  const pool = exact.length ? exact : allowRenamed ? sameSize : [];
  if (pool.length === 0) return { kind: sameSize.length ? "renamed-only" : "missing", candidates: sameSize };
  if (pool.length > 1) {
    const hashes = new Set();
    for (const p of pool) hashes.add(await sha256File(p));
    if (hashes.size > 1) return { kind: "ambiguous", candidates: pool };
  }
  return { kind: "found", path: pool[0], duplicates: pool.length - 1 };
}

/** What the target already holds for this manifest entry. Never suggests replacing or deleting anything. */
export function classify(entry, existing) {
  const same = existing.filter((d) => d.filename === entry.filename);
  if (same.length === 0) return { kind: "absent" };
  const pick = (status) => same.find((d) => d.status === status && d.sizeBytes === entry.size_bytes);
  const ready = pick("ready");
  if (ready) return { kind: "present", doc: ready };
  const busy = pick("processing");
  if (busy) return { kind: "in-progress", doc: busy };
  const failed = pick("failed");
  if (failed) return { kind: "failed-earlier", doc: failed };
  return { kind: "name-conflict", doc: same[0] };
}

/** Compares a finished document with the manifest. Page count must match exactly; chunk count is reported as a warning. */
export function verifyDocument(entry, dto) {
  const issues = [];
  if (dto.status !== "ready") issues.push(`status is ${dto.status}${dto.error ? `: ${dto.error}` : ""}`);
  if (entry.page_count != null && dto.pageCount !== entry.page_count) issues.push(`page count ${dto.pageCount} (expected ${entry.page_count})`);
  if (entry.chunk_count != null && dto.chunkCount !== entry.chunk_count) issues.push(`chunk count ${dto.chunkCount} (expected ${entry.chunk_count})`);
  if (dto.status === "ready" && dto.indexCurrent === false) issues.push("indexed with a different embedding model");
  return { ok: issues.length === 0, issues };
}

// ── HTTP (node:http/https so the wait for a long, synchronous import is governed by our own timeout, not a fixed 5 minutes) ──
function send(url, { method, headers, timeoutMs, writeBody }) {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === "https:" ? https : http;
    const req = lib.request(url, { method, headers }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, text: Buffer.concat(chunks).toString("utf8") }));
      res.on("error", reject);
    });
    req.setTimeout(timeoutMs, () => req.destroy(Object.assign(new Error("no answer within the time limit"), { code: "CLIENT_TIMEOUT" })));
    req.on("error", reject);
    if (writeBody) writeBody(req);
    else req.end();
  });
}
const parseJson = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

class Session {
  constructor(base) {
    this.base = base;
    this.cookie = "";
  }
  async login(email, password) {
    const body = Buffer.from(JSON.stringify({ email, password }));
    const res = await send(new URL("/api/auth/login", this.base), {
      method: "POST",
      headers: { "content-type": "application/json", "content-length": body.length, accept: "application/json" },
      timeoutMs: 180_000,
      writeBody: (r) => r.end(body),
    });
    const json = parseJson(res.text);
    if (res.status === 429) throw new Error("Too many sign-in attempts: wait a few minutes.");
    if (res.status === 403) throw new Error(`Sign-in refused: ${json?.error ?? "forbidden"}`);
    if (res.status !== 200) throw new Error("Sign-in failed: check the email and password (the server gives no more detail).");
    if (json?.passwordChangeRequired) throw new Error("This account must choose a new password first: sign in once in the browser, then run again.");
    this.cookie = (res.headers["set-cookie"] ?? []).map((c) => c.split(";")[0]).join("; ");
    if (!this.cookie) throw new Error("Signed in, but the server sent no session cookie.");
  }
  async getJson(p, timeoutMs = 180_000) {
    const res = await send(new URL(p, this.base), { method: "GET", headers: { cookie: this.cookie, accept: "application/json" }, timeoutMs });
    return { status: res.status, json: parseJson(res.text) };
  }
  async postJson(p, payload, timeoutMs) {
    const body = Buffer.from(JSON.stringify(payload));
    const res = await send(new URL(p, this.base), {
      method: "POST",
      headers: { cookie: this.cookie, "content-type": "application/json", "content-length": body.length, accept: "application/json" },
      timeoutMs,
      writeBody: (r) => r.end(body),
    });
    return { status: res.status, json: parseJson(res.text) };
  }
  async listDocuments() {
    const { status, json } = await this.getJson("/api/documents");
    if (status !== 200 || !Array.isArray(json?.documents)) throw new Error(`Could not list documents (HTTP ${status}).`);
    return json.documents;
  }
  /** Streams the file as multipart/form-data (field "file") without loading it into memory. */
  async uploadPdf(filename, filePath, timeoutMs) {
    const boundary = `----kbmigrate${crypto.randomBytes(12).toString("hex")}`;
    const safeName = filename.replace(/[\r\n]/g, "_").replace(/"/g, "%22");
    const head = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${safeName}"\r\nContent-Type: application/pdf\r\n\r\n`, "utf8");
    const tail = Buffer.from(`\r\n--${boundary}--\r\n`, "utf8");
    const size = fs.statSync(filePath).size;
    const res = await send(new URL("/api/documents", this.base), {
      method: "POST",
      headers: { cookie: this.cookie, "content-type": `multipart/form-data; boundary=${boundary}`, "content-length": head.length + size + tail.length, accept: "application/json" },
      timeoutMs,
      writeBody: (req) => {
        req.write(head);
        const rs = fs.createReadStream(filePath);
        rs.on("error", (e) => req.destroy(e));
        rs.on("end", () => req.end(tail));
        rs.pipe(req, { end: false });
      },
    });
    return { status: res.status, json: parseJson(res.text) };
  }
}

async function waitUntilSettled(session, entry, { pollMs, maxMs }) {
  const until = Date.now() + maxMs;
  for (;;) {
    const docs = await session.listDocuments();
    const doc = docs.find((d) => d.filename === entry.filename && d.sizeBytes === entry.size_bytes);
    if (doc && doc.status !== "processing") return doc;
    if (Date.now() > until) return doc ?? null;
    await sleep(pollMs);
  }
}

/** Uploads one file. A lost answer never causes a second upload: the document list is re-read first. */
async function uploadWithRecovery(session, entry, filePath, o, log) {
  const timeoutMs = o.timeoutMin * 60_000;
  let lastError = "";
  for (let attempt = 0; attempt <= o.retries; attempt++) {
    try {
      const res = await session.uploadPdf(entry.filename, filePath, timeoutMs);
      if (res.status === 201) return { outcome: "uploaded", doc: res.json?.document ?? null };
      if (res.status === 422) return { outcome: "failed", doc: res.json?.document ?? null, message: res.json?.document?.error ?? "could not be processed" };
      if (res.status === 413) return { outcome: "too-large", message: res.json?.error ?? "the server's upload limit was exceeded" };
      if (res.status === 401 || res.status === 403) return { outcome: "auth", message: `HTTP ${res.status}: ${res.json?.error ?? "not allowed"}` };
      if (res.status === 400 || res.status === 415) return { outcome: "rejected", message: `HTTP ${res.status}: ${res.json?.error ?? "rejected"}` };
      lastError = `HTTP ${res.status}`;
    } catch (e) {
      lastError = e?.code ?? e?.message ?? "network error";
    }
    log(`    no usable answer (${lastError}); checking whether the server already has it before trying again`);
    await sleep(Math.min(30_000, o.retryWaitSec * 1000 * 2 ** attempt));
    try {
      const docs = await session.listDocuments();
      const have = docs.find((d) => d.filename === entry.filename && d.sizeBytes === entry.size_bytes);
      if (have) return { outcome: "adopted", doc: have };
    } catch (e) {
      lastError = `${lastError}; list failed (${e?.message ?? e})`;
    }
  }
  return { outcome: "gave-up", message: lastError };
}

function promptLine(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, (a) => {
      rl.close();
      resolve(a.trim());
    });
  });
}
function promptHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => {
      if (s.includes(question)) process.stdout.write(s);
    };
    rl.question(question, (a) => {
      rl.close();
      process.stdout.write("\n");
      resolve(a);
    });
  });
}

const HELP = `Usage: node scripts/migrate-documents.mjs --base <https://app> --manifest <manifest.json> --source <folder> [--source <folder> ...]
  [--apply] [--limit N] [--only <filename>] [--allow-renamed] [--retries N] [--retry-wait-sec N] [--timeout-min N] [--report <file>]
  [--ask-check "<question>" --ask-doc "<filename>"]
Without --apply nothing is uploaded: it only signs in, lists the target's documents and prints the plan.`;

export async function main(argv, env = process.env, out = (s) => console.log(s)) {
  const o = parseArgs(argv);
  if (o.help) {
    out(HELP);
    return { code: 0 };
  }
  if (!o.base || !o.manifest || o.sources.length === 0) throw new Error(`--base, --manifest and at least one --source are required.\n${HELP}`);
  const base = normalizeBase(o.base);
  const manifest = JSON.parse(fs.readFileSync(o.manifest, "utf8"));
  if (!Array.isArray(manifest.documents)) throw new Error("The manifest has no documents list.");
  let entries = manifest.documents;
  if (o.only) entries = entries.filter((e) => e.filename === o.only);
  if (entries.length === 0) throw new Error("No manifest entries selected.");

  out(`Target: ${base}   mode: ${o.apply ? "APPLY (will upload)" : "dry run (read-only)"}   manifest entries: ${entries.length}`);
  const email = env.KB_MIGRATE_EMAIL || (await promptLine("Owner email for the target: "));
  const password = env.KB_MIGRATE_PASSWORD || (await promptHidden("Password (not shown): "));
  const session = new Session(base);
  await session.login(email, password);
  out("Signed in.");

  const existing = await session.listDocuments();
  out(`Target currently holds ${existing.length} documents.`);
  out(`Indexing source folders: ${o.sources.join(", ")}`);
  const index = await indexSources(o.sources);

  const plan = [];
  for (const entry of entries) {
    const have = classify(entry, existing);
    let action;
    let file = null;
    let note = "";
    if (have.kind === "present") action = "skip-present";
    else if (have.kind === "in-progress") action = "wait-in-progress";
    else if (have.kind === "failed-earlier") {
      action = "needs-decision";
      note = "a failed record with this name already exists on the target; nothing is deleted automatically";
    } else if (have.kind === "name-conflict") {
      action = "needs-decision";
      note = `a different document with this name exists (${have.doc.sizeBytes} bytes, expected ${entry.size_bytes})`;
    } else {
      const found = await resolveOriginal(entry, index, { allowRenamed: o.allowRenamed });
      if (found.kind === "found") {
        action = "upload";
        file = found.path;
      } else if (found.kind === "ambiguous") {
        action = "needs-decision";
        note = `${found.candidates.length} different files match this name and size`;
      } else if (found.kind === "renamed-only") {
        action = "missing-original";
        note = "only a renamed copy with this exact size was found (use --allow-renamed to accept it)";
      } else action = "missing-original";
    }
    plan.push({ entry, action, file, note, existing: have.doc ?? null });
  }
  const tally = (a) => plan.filter((p) => p.action === a).length;
  out(`Plan: upload ${tally("upload")}, already present ${tally("skip-present")}, in progress ${tally("wait-in-progress")}, missing original ${tally("missing-original")}, needs decision ${tally("needs-decision")}`);
  for (const p of plan.filter((x) => x.action === "needs-decision" || x.action === "missing-original")) out(`  ${p.action}: ${p.entry.filename}${p.note ? `  (${p.note})` : ""}`);

  const results = plan.map((p) => ({ filename: p.entry.filename, sizeBytes: p.entry.size_bytes, action: p.action, note: p.note || undefined }));
  const byName = new Map(results.map((r) => [r.filename, r]));
  let stop = false;
  const tooLarge = [];

  if (o.apply) {
    let done = 0;
    for (const p of plan.filter((x) => x.action === "upload")) {
      if (done >= o.limit || stop) break;
      done++;
      const r = byName.get(p.entry.filename);
      out(`[${done}] uploading ${p.entry.filename} (${(p.entry.size_bytes / 1048576).toFixed(1)} MB)`);
      const t0 = Date.now();
      const up = await uploadWithRecovery(session, p.entry, p.file, o, out);
      r.outcome = up.outcome;
      r.seconds = Math.round((Date.now() - t0) / 1000);
      let dto = up.doc;
      if (up.outcome === "adopted" && dto?.status === "processing") dto = await waitUntilSettled(session, p.entry, { pollMs: 5000, maxMs: 30 * 60_000 });
      if (dto) {
        const v = verifyDocument(p.entry, dto);
        Object.assign(r, { status: dto.status, pageCount: dto.pageCount, chunkCount: dto.chunkCount, verified: v.ok, issues: v.issues.length ? v.issues : undefined });
        out(`    ${dto.status}: ${dto.pageCount ?? "-"} pages, ${dto.chunkCount} chunks in ${r.seconds}s${v.ok ? "  (matches the manifest)" : `  CHECK: ${v.issues.join("; ")}`}`);
      } else {
        r.message = up.message;
        out(`    ${up.outcome}: ${up.message ?? ""}`);
      }
      if (up.outcome === "too-large") {
        // The limit applies to this file only: carry on with the others and report it at the end.
        tooLarge.push(p.entry.filename);
        out("    over the target's upload limit (MAX_UPLOAD_MB): not imported, continuing with the next file");
      } else if (up.outcome === "auth" || up.outcome === "gave-up") {
        out("    stopping the run: fix the cause above and run again (finished documents will be skipped)");
        stop = true;
      }
    }
  }
  if (tooLarge.length) out(`Over the target's upload limit (MAX_UPLOAD_MB), raise it and run again to import: ${tooLarge.join("; ")}`);

  // Final check against what the target holds now.
  let final = existing;
  try {
    final = await session.listDocuments();
  } catch {
    /* keep the earlier list */
  }
  let verifiedReady = 0;
  for (const r of results) {
    const entry = entries.find((e) => e.filename === r.filename);
    const dto = final.find((d) => d.filename === r.filename && d.sizeBytes === entry.size_bytes);
    if (dto) {
      const v = verifyDocument(entry, dto);
      r.finalStatus = dto.status;
      r.finalMatchesManifest = v.ok;
      if (dto.status === "ready") verifiedReady++;
    }
  }
  out(`Final: ${verifiedReady} of ${entries.length} manifest entries are ready on the target; target now holds ${final.length} documents.`);

  if (o.askCheck && o.askDoc) {
    const dto = final.find((d) => d.filename === o.askDoc && d.status === "ready");
    if (!dto) out(`Search check skipped: "${o.askDoc}" is not ready on the target.`);
    else {
      out(`Search check on "${o.askDoc}" (this uses the target's AI provider once)...`);
      const res = await session.postJson("/api/ask", { question: o.askCheck, documentIds: [dto.id] }, 180_000);
      const cites = res.json?.assistantMessage?.citations ?? [];
      const hit = cites.some((c) => c.documentId === dto.id);
      out(res.status === 200 ? `    answer received; ${cites.length} passages retrieved; from this document: ${hit ? "YES" : "NO"}` : `    HTTP ${res.status}: ${res.json?.error ?? "no answer"}`);
      results.push({ filename: o.askDoc, askCheck: { http: res.status, retrievedFromDocument: hit, passages: cites.length } });
    }
  }

  const report = { when: new Date().toISOString(), target: base, applied: o.apply, manifestEntries: entries.length, readyOnTarget: verifiedReady, results };
  if (o.report) fs.writeFileSync(o.report, JSON.stringify(report, null, 1));
  return { code: stop || tooLarge.length ? 2 : 0, report };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2))
    .then((r) => process.exit(r.code))
    .catch((e) => {
      console.error(e instanceof Error ? e.message : e);
      process.exit(1);
    });
}
