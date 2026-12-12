import type Database from "better-sqlite3";
import { beforeEach, describe, expect, it } from "vitest";
import { applySeed, planSeed } from "../scripts/seed-demo-documents.mjs";
import { seedOrganization } from "./harness";
import { memoryDb } from "./helpers";

// `npm run demo:seed-docs` gives the Demo workspace its own copy of the documents that are already processed in another workspace,
// so the public demo account shows a full knowledge base without uploading anything by hand. The copy must never reach back into the
// source (nothing changed there), must stay inside the demo workspace, and must be safe to repeat.

const embedding = (seed: number) => Buffer.from(new Float32Array(384).fill(seed).buffer);

function addDocument(db: Database.Database, orgId: string, name: string, size: number, chunks: number, options: { status?: string; mime?: string; sourceType?: string | null } = {}) {
  const id = `${orgId}-${name}`;
  db.prepare(
    `INSERT INTO documents (id, org_id, filename, mime_type, size_bytes, page_count, status, chunk_count, source_type) VALUES (?, ?, ?, ?, ?, 3, ?, ?, ?)`,
  ).run(id, orgId, name, options.mime ?? "application/pdf", size, options.status ?? "ready", chunks, options.sourceType ?? null);
  for (let i = 0; i < chunks; i += 1) {
    db.prepare(`INSERT INTO chunks (id, org_id, document_id, chunk_index, content, page_start, page_end, embedding, embedding_model) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Xenova/bge-small-en-v1.5')`).run(
      `${id}-c${i}`,
      orgId,
      id,
      i,
      `${name} passage ${i}`,
      i + 1,
      i + 1,
      embedding(i + 1),
    );
  }
  return id;
}

describe("demo document seeding", () => {
  let db: Database.Database;
  let source: string;
  let target: string;

  beforeEach(() => {
    db = memoryDb();
    source = seedOrganization(db, "Default workspace-test");
    target = seedOrganization(db, "Demo workspace-test");
  });

  const names = { from: "Default workspace-test", to: "Demo workspace-test" };
  const counts = (org: string) => db.prepare("SELECT (SELECT COUNT(*) FROM documents WHERE org_id = ?) AS d, (SELECT COUNT(*) FROM chunks WHERE org_id = ?) AS c").get(org, org) as { d: number; c: number };

  it("copies ready PDFs with every chunk, text, page number and embedding, into the target workspace only", () => {
    addDocument(db, source, "Rosacea.pdf", 1000, 3);
    addDocument(db, source, "Metformin.pdf", 2000, 5);
    const before = counts(source);

    const plan = planSeed(db, names);
    expect(plan.blockers).toEqual([]);
    expect(plan.toCopy.map((d: { filename: string }) => d.filename)).toEqual(["Metformin.pdf", "Rosacea.pdf"]);
    expect(plan.chunks).toBe(8);

    expect(applySeed(db, plan)).toEqual({ docs: 2, chunks: 8 });
    expect(counts(target)).toEqual({ d: 2, c: 8 });
    expect(counts(source)).toEqual(before); // nothing in the source changed

    const copy = db.prepare("SELECT c.content, c.page_start, c.embedding, d.status, d.page_count FROM chunks c JOIN documents d ON d.id = c.document_id WHERE d.org_id = ? AND d.filename = 'Metformin.pdf' AND c.chunk_index = 4").get(target) as { content: string; page_start: number; embedding: Buffer; status: string; page_count: number };
    expect(copy.content).toBe("Metformin.pdf passage 4");
    expect(copy.page_start).toBe(5);
    expect(copy.status).toBe("ready");
    expect(copy.page_count).toBe(3);
    expect(Buffer.compare(copy.embedding, embedding(5))).toBe(0);
    // new identities, so deleting a copy can never reach the original
    expect(db.prepare("SELECT COUNT(*) AS n FROM documents WHERE id IN (SELECT id FROM documents GROUP BY id HAVING COUNT(*) > 1)").get()).toEqual({ n: 0 });
  });

  it("is safe to repeat: a document already in the target is skipped, not duplicated", () => {
    addDocument(db, source, "Rosacea.pdf", 1000, 2);
    applySeed(db, planSeed(db, names));
    addDocument(db, source, "Hypertension.pdf", 3000, 4);

    const again = planSeed(db, names);
    expect(again.skipped.map((d: { filename: string }) => d.filename)).toEqual(["Rosacea.pdf"]);
    expect(again.toCopy.map((d: { filename: string }) => d.filename)).toEqual(["Hypertension.pdf"]);
    applySeed(db, again);
    expect(counts(target)).toEqual({ d: 2, c: 6 });
    expect(planSeed(db, names).toCopy).toEqual([]);
  });

  it("copies only finished PDF uploads: not failed or processing documents, website pages or other file types", () => {
    addDocument(db, source, "Good.pdf", 1, 1);
    addDocument(db, source, "Failed.pdf", 2, 0, { status: "failed" });
    addDocument(db, source, "Working.pdf", 3, 0, { status: "processing" });
    addDocument(db, source, "Page.html", 4, 1, { mime: "text/html" });
    addDocument(db, source, "Synced.pdf", 5, 1, { sourceType: "website" });
    expect(planSeed(db, names).toCopy.map((d: { filename: string }) => d.filename)).toEqual(["Good.pdf"]);
  });

  it("does not copy a document whose chunk rows disagree with its recorded count, and says so", () => {
    const id = addDocument(db, source, "Broken.pdf", 1, 3);
    db.prepare("DELETE FROM chunks WHERE document_id = ? AND chunk_index = 2").run(id);
    const plan = planSeed(db, names);
    expect(plan.toCopy).toEqual([]);
    expect(plan.problems).toEqual(["Broken.pdf: 2 chunk rows but 3 recorded"]);
  });

  it("stops with a clear reason when a workspace is missing or both names are the same", () => {
    expect(planSeed(db, { from: "Nope", to: names.to }).blockers).toEqual(['There is no workspace named "Nope".']);
    expect(planSeed(db, { from: names.from, to: "Nope" }).blockers[0]).toMatch(/There is no workspace named "Nope"/);
    expect(planSeed(db, { from: names.from, to: names.from }).blockers).toEqual(["The source and the target are the same workspace."]);
    expect(() => applySeed(db, planSeed(db, { from: "Nope", to: names.to }))).toThrow(/no workspace named "Nope"/);
  });

  it("is all-or-nothing: if anything fails part-way, nothing is left behind in the target", () => {
    addDocument(db, source, "A.pdf", 1, 2);
    addDocument(db, source, "B.pdf", 2, 2);
    const plan = planSeed(db, names);
    // sabotage the second document's chunk so that its insert violates a constraint (NOT NULL embedding)
    db.prepare("UPDATE chunks SET embedding = x'00' WHERE document_id = ?").run(`${source}-B.pdf`);
    db.exec("CREATE TRIGGER fail_b BEFORE INSERT ON chunks WHEN NEW.content LIKE 'B.pdf%' BEGIN SELECT RAISE(ABORT, 'boom'); END");
    expect(() => applySeed(db, plan)).toThrow(/boom/);
    expect(counts(target)).toEqual({ d: 0, c: 0 });
  });
});
