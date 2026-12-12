#!/usr/bin/env node
/**
 * Development helper: gives the "Demo workspace" its OWN copy of the documents that are already in another workspace, so that signing in
 * with the demo account shows a full knowledge base without uploading anything by hand.
 *
 *   npm run demo:seed-docs                 dry run: reports what would be copied, changes nothing
 *   npm run demo:seed-docs -- --apply      copies them (after a consistent backup of the database)
 *   options: --from "<workspace>" (default "Default workspace")   --to "<workspace>" (default "Demo workspace")   --db <file>
 *
 * What it copies: ready PDF uploads (document row + every chunk with its stored text, page numbers and embedding). It does NOT read or
 * re-process the PDF files: the text, pages and embeddings that the normal ingestion already produced are reused as they are. The copies
 * belong to the target workspace only (new ids, and the database's own triggers check that every chunk matches its document's workspace),
 * so the demo account never sees the source workspace and deleting a copy never touches the original.
 *
 * Safe to repeat: a document that is already in the target (same filename and size) is skipped. Nothing is ever deleted or changed in
 * the source. Refuses to run when NODE_ENV=production: the demo account is a development convenience.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_FROM = "Default workspace";
export const DEFAULT_TO = "Demo workspace";
export const MIN_SCHEMA_VERSION = 15; // documents.org_id and chunks.org_id exist from here

const key = (filename, size) => `${filename}\u0000${size}`;

function findWorkspace(db, name) {
  return db.prepare("SELECT id, name FROM organizations WHERE name = ?").all(name);
}

/** Read-only: what would be copied and what stops it. */
export function planSeed(db, { from = DEFAULT_FROM, to = DEFAULT_TO } = {}) {
  const blockers = [];
  const sources = findWorkspace(db, from);
  const targets = findWorkspace(db, to);
  if (sources.length !== 1) blockers.push(sources.length ? `There is more than one workspace named "${from}".` : `There is no workspace named "${from}".`);
  if (targets.length !== 1) blockers.push(targets.length ? `There is more than one workspace named "${to}".` : `There is no workspace named "${to}". Start the app once with the demo account configured (DEMO_USER_PASSWORD) so that it creates it.`);
  if (blockers.length) return { blockers, source: null, target: null, toCopy: [], skipped: [], chunks: 0, problems: [] };
  const source = sources[0];
  const target = targets[0];
  if (source.id === target.id) return { blockers: ["The source and the target are the same workspace."], source, target, toCopy: [], skipped: [], chunks: 0, problems: [] };

  const docs = db
    .prepare(
      `SELECT d.*, (SELECT COUNT(*) FROM chunks c WHERE c.document_id = d.id) AS real_chunks
         FROM documents d
        WHERE d.org_id = ? AND d.status = 'ready' AND d.mime_type = 'application/pdf'
          AND (d.source_type IS NULL OR d.source_type = 'upload') AND d.integration_id IS NULL
        ORDER BY d.filename`,
    )
    .all(source.id);
  const have = new Set(db.prepare("SELECT filename, size_bytes FROM documents WHERE org_id = ?").all(target.id).map((d) => key(d.filename, d.size_bytes)));
  const toCopy = [];
  const skipped = [];
  const problems = [];
  for (const d of docs) {
    if (have.has(key(d.filename, d.size_bytes))) skipped.push(d);
    else if (d.real_chunks === 0 || d.real_chunks !== d.chunk_count) problems.push(`${d.filename}: ${d.real_chunks} chunk rows but ${d.chunk_count} recorded`);
    else toCopy.push(d);
  }
  return { blockers, source, target, toCopy, skipped, problems, chunks: toCopy.reduce((n, d) => n + d.real_chunks, 0) };
}

/** Copies the planned documents in ONE transaction (all or nothing) and checks the result. */
export function applySeed(db, plan) {
  if (plan.blockers.length) throw new Error(plan.blockers.join(" "));
  const insertDoc = db.prepare(
    `INSERT INTO documents (id, filename, mime_type, size_bytes, page_count, status, error, chunk_count, created_at, source_type, source_url, source_external_id, integration_id, content_hash, source_modified_at, org_id)
     VALUES (@id, @filename, @mime_type, @size_bytes, @page_count, 'ready', NULL, @chunk_count, @created_at, NULL, NULL, NULL, NULL, NULL, NULL, @org_id)`,
  );
  const readChunks = db.prepare("SELECT chunk_index, content, page_start, page_end, embedding, embedding_model FROM chunks WHERE document_id = ? ORDER BY chunk_index");
  const insertChunk = db.prepare(
    `INSERT INTO chunks (id, document_id, chunk_index, content, page_start, page_end, embedding, embedding_model, org_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  let docs = 0;
  let chunks = 0;
  db.transaction(() => {
    for (const d of plan.toCopy) {
      const id = crypto.randomUUID();
      insertDoc.run({ id, filename: d.filename, mime_type: d.mime_type, size_bytes: d.size_bytes, page_count: d.page_count, chunk_count: d.chunk_count, created_at: d.created_at, org_id: plan.target.id });
      // .all(), not .iterate(): better-sqlite3 refuses to run another statement while a query is still being iterated.
      for (const c of readChunks.all(d.id)) {
        insertChunk.run(crypto.randomUUID(), id, c.chunk_index, c.content, c.page_start, c.page_end, c.embedding, c.embedding_model, plan.target.id);
        chunks += 1;
      }
      docs += 1;
    }
  })();

  // Check what is now there, not what we meant to write.
  const bad = db
    .prepare(
      `SELECT d.filename FROM documents d WHERE d.org_id = ? AND d.status = 'ready'
         AND (SELECT COUNT(*) FROM chunks c WHERE c.document_id = d.id) <> d.chunk_count`,
    )
    .all(plan.target.id);
  if (bad.length) throw new Error(`Chunk counts do not match for: ${bad.map((b) => b.filename).join(", ")}`);
  return { docs, chunks };
}

export async function main(argv = process.argv.slice(2), env = process.env, print = console.log) {
  const args = [...argv];
  const take = (flag) => {
    const i = args.indexOf(flag);
    if (i === -1) return undefined;
    const value = args[i + 1];
    args.splice(i, value === undefined ? 1 : 2);
    return value;
  };
  const from = take("--from") ?? DEFAULT_FROM;
  const to = take("--to") ?? DEFAULT_TO;
  const dbArg = take("--db");
  const apply = args.includes("--apply");
  const unknown = args.filter((a) => a !== "--apply");
  if (unknown.length) {
    print('Usage: npm run demo:seed-docs [-- --apply] [--from "Default workspace"] [--to "Demo workspace"] [--db <file>]\n  (no flags) dry run: report only, change nothing\n  --apply    copy the documents into the demo workspace (a backup of the database is made first)');
    return unknown.includes("--help") ? 0 : 2;
  }
  if (env.NODE_ENV === "production") {
    print("Refusing to run with NODE_ENV=production: the demo account is a development convenience. Nothing was changed.");
    return 1;
  }

  const file = dbArg ? path.resolve(dbArg) : path.join(path.resolve(process.cwd(), env.DATA_DIR?.trim() || "./data"), "kb.sqlite");
  if (!fs.existsSync(file)) {
    print(`There is no database at ${file}. Nothing was changed.`);
    return 1;
  }
  const Database = createRequire(import.meta.url)("better-sqlite3");
  const db = new Database(file, { readonly: !apply }); // a dry run can't write even by accident
  try {
    db.pragma("foreign_keys = ON");
    db.pragma("busy_timeout = 5000");
    const version = db.pragma("user_version", { simple: true });
    if (version < MIN_SCHEMA_VERSION) {
      print(`The database is at schema v${version}; this needs v${MIN_SCHEMA_VERSION} or newer. Start the application once so that it migrates. Nothing was changed.`);
      return 1;
    }
    const plan = planSeed(db, { from, to });
    for (const b of plan.blockers) print(`Cannot continue: ${b}`);
    if (plan.blockers.length) return 1;
    print(`From "${plan.source.name}" into "${plan.target.name}":`);
    print(`  ${plan.toCopy.length} PDF document(s) to copy (${plan.chunks} chunks with their embeddings), ${plan.skipped.length} already there and skipped.`);
    for (const p of plan.problems) print(`  Not copied: ${p}`);
    if (plan.toCopy.length === 0) {
      print("Nothing to copy.");
      return plan.problems.length ? 1 : 0;
    }
    if (!apply) {
      print("Dry run only: nothing was changed. Re-run with --apply to copy them.");
      return 0;
    }
    const backup = `${file}.pre-demo-seed-${new Date().toISOString().replace(/[:.]/g, "-")}.bak`;
    db.prepare("VACUUM INTO ?").run(backup); // consistent even while the app is running; restoring it is the rollback
    print(`Backed up the database to ${path.basename(backup)} (in the data folder).`);
    const done = applySeed(db, plan);
    print(`Done: copied ${done.docs} document(s) and ${done.chunks} chunks into "${plan.target.name}". Nothing in "${plan.source.name}" was changed.`);
    return plan.problems.length ? 1 : 0;
  } finally {
    db.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => process.exit(code),
    (err) => {
      console.error(`Failed: ${err instanceof Error ? err.message : String(err)}`);
      process.exit(1);
    },
  );
}
