import type Database from "better-sqlite3";

export const DEFAULT_FROM: string;
export const DEFAULT_TO: string;
export const MIN_SCHEMA_VERSION: number;

export interface SeedDocument {
  id: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  page_count: number | null;
  chunk_count: number;
  created_at: string;
  real_chunks: number;
}

export interface SeedPlan {
  blockers: string[];
  source: { id: string; name: string } | null;
  target: { id: string; name: string } | null;
  toCopy: SeedDocument[];
  skipped: SeedDocument[];
  problems: string[];
  chunks: number;
}

export function planSeed(db: Database.Database, options?: { from?: string; to?: string }): SeedPlan;
export function applySeed(db: Database.Database, plan: SeedPlan): { docs: number; chunks: number };
export function main(argv?: string[], env?: Record<string, string | undefined>, print?: (line: string) => void): Promise<number>;
