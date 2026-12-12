import type { MockEnv, MockPaths, MockSecrets } from "./mock-consultations.mjs";

export const DEFAULT_DEV_PORT: number;
export const DEFAULT_STANDIN_PORT: number;
export const DEMO_EMAIL: string;

export interface DevDemoPaths {
  root: string;
  db: string;
  audio: string;
  run: string;
  tmp: string;
  secrets: string;
  credentials: string;
  appOut: string;
  standInOut: string;
}

export interface DevDemoSecrets extends MockSecrets {
  demoEmail: string;
  demoPassword: string;
  mfaKey: string;
}

export function devDemoPaths(repoRoot?: string): DevDemoPaths;
export function readablePassword(length?: number, random?: (max: number) => number): string;
export function generateDevDemoSecrets(random?: (size: number) => Buffer): DevDemoSecrets;
export function buildDevDemoEnv(input: {
  paths: DevDemoPaths | MockPaths;
  port: number;
  standInPort: number;
  secrets: DevDemoSecrets;
  parentEnv?: Record<string, string | undefined>;
}): MockEnv;
