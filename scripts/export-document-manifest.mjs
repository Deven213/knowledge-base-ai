#!/usr/bin/env node
// Writes a manifest (the list of documents a migration must reproduce) from a Knowledge Base database.
//
//   node scripts/export-document-manifest.mjs --db <kb.sqlite> --out <manifest.json> [--exclude-prefix "Quotes to Scrape"]
//
// READ-ONLY: the database is opened read-only. Point it at a snapshot made with `VACUUM INTO` rather than at a live database with a
// write-ahead log. The manifest holds filenames, byte sizes, page counts and chunk counts only: no document text, no users, no keys.
// Only PDFs are listed (the migration tool uploads PDFs).
import fs from "node:fs";
import Database from "better-sqlite3";

function parse(argv) {
  const o = { db: null, out: null, exclude: [] };
  for (let i = 0; i < argv.length; i++) {
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${argv[i]}`);
      return argv[++i];
    };
    if (argv[i] === "--db") o.db = next();
    else if (argv[i] === "--out") o.out = next();
    else if (argv[i] === "--exclude-prefix") o.exclude.push(next());
    else throw new Error(`Unknown option ${argv[i]}`);
  }
  if (!o.db || !o.out) throw new Error("Usage: --db <kb.sqlite> --out <manifest.json> [--exclude-prefix <text>]");
  return o;
}

try {
  const o = parse(process.argv.slice(2));
  if (!fs.existsSync(o.db)) throw new Error(`Database not found: ${o.db}`);
  if (fs.existsSync(o.out)) throw new Error(`Refusing to overwrite ${o.out}`);
  const db = new Database(o.db, { readonly: true });
  const rows = db
    .prepare("SELECT filename, size_bytes, page_count, chunk_count FROM documents WHERE mime_type = 'application/pdf' AND status = 'ready' ORDER BY filename")
    .all()
    .filter((r) => !o.exclude.some((p) => r.filename.startsWith(p)));
  db.close();
  const manifest = { generatedAt: new Date().toISOString(), count: rows.length, documents: rows };
  fs.writeFileSync(o.out, JSON.stringify(manifest, null, 1));
  console.log(`wrote ${o.out}: ${rows.length} PDF documents`);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}
