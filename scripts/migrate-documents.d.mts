export interface ManifestEntry {
  filename: string;
  size_bytes: number;
  page_count: number | null;
  chunk_count: number | null;
}
export interface TargetDocument {
  id: string;
  filename: string;
  sizeBytes: number;
  pageCount: number | null;
  status: "processing" | "ready" | "failed";
  error: string | null;
  chunkCount: number;
  indexCurrent?: boolean;
}
export interface Options {
  base: string | null;
  manifest: string | null;
  sources: string[];
  apply: boolean;
  limit: number;
  only: string | null;
  allowRenamed: boolean;
  retries: number;
  timeoutMin: number;
  retryWaitSec: number;
  report: string | null;
  askCheck: string | null;
  askDoc: string | null;
  help: boolean;
}
export function parseArgs(argv: string[]): Options;
export function normalizeBase(raw: string): string;
export function indexSources(dirs: string[]): Promise<Map<number, string[]>>;
export function resolveOriginal(
  entry: ManifestEntry,
  index: Map<number, string[]>,
  opts?: { allowRenamed?: boolean },
): Promise<{ kind: "found"; path: string; duplicates: number } | { kind: "ambiguous" | "renamed-only" | "missing"; candidates: string[] }>;
export function classify(
  entry: ManifestEntry,
  existing: TargetDocument[],
): { kind: "absent" } | { kind: "present" | "in-progress" | "failed-earlier" | "name-conflict"; doc: TargetDocument };
export function verifyDocument(entry: ManifestEntry, dto: TargetDocument): { ok: boolean; issues: string[] };
export function main(
  argv: string[],
  env?: Record<string, string | undefined>,
  out?: (line: string) => void,
): Promise<{ code: number; report?: unknown }>;
