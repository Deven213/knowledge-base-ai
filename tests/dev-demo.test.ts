import path from "node:path";
import { describe, expect, it } from "vitest";
import { passwordProblem } from "@/server/auth/password";
import { assertIsolated, BLOCKED_ENV, REPO_ROOT } from "../scripts/mock-consultations.mjs";
import { buildDevDemoEnv, DEFAULT_DEV_PORT, DEFAULT_STANDIN_PORT, DEMO_EMAIL, devDemoPaths, generateDevDemoSecrets, readablePassword } from "../scripts/dev-demo.mjs";

// `npm run dev:demo` (scripts/dev-demo.mjs): the dev server with the demo account switched on, on a throwaway database. These pin down that
// the demo settings exist only in that process, that the real data and real keys cannot leak in, and that the demo password it makes is one
// the app accepts.

const REAL_DATA = path.join(REPO_ROOT, "data");
const sentinel = (name: string) => `REAL-SECRET-SENTINEL-${name}`;

describe("the dev demo environment", () => {
  const secrets = generateDevDemoSecrets();
  const paths = devDemoPaths();
  const dirtyShell = { PATH: process.env.PATH ?? "/usr/bin", GEMINI_API_KEY: sentinel("GEMINI"), OPENAI_API_KEY: sentinel("OPENAI"), DEMO_USER_PASSWORD: sentinel("DEMO"), MFA_ENCRYPTION_KEY: sentinel("MFA"), DATA_DIR: REAL_DATA, NODE_OPTIONS: "--inspect=0.0.0.0:9229" };
  const env = buildDevDemoEnv({ paths, port: DEFAULT_DEV_PORT, standInPort: DEFAULT_STANDIN_PORT, secrets, parentEnv: dirtyShell });

  it("turns the demo account on, with the throwaway demo credentials and nothing from the shell", () => {
    expect(env.DEMO_SHOW_CREDENTIALS).toBe("true");
    expect(env.DEMO_USER_EMAIL).toBe(DEMO_EMAIL);
    expect(env.DEMO_USER_PASSWORD).toBe(secrets.demoPassword);
    expect(env.DEMO_USER_PASSWORD).not.toContain("SENTINEL");
    expect(env.MFA_ENCRYPTION_KEY).toBe(secrets.mfaKey);
  });

  it("keeps every real key and the real data folder out", () => {
    expect(JSON.stringify(env)).not.toContain("SENTINEL");
    expect(env.OPENAI_API_KEY).toBe("");
    expect(env.ANTHROPIC_API_KEY).toBe("");
    expect(env.GEMINI_API_KEY).not.toContain("SENTINEL");
    expect(path.resolve(env.DATA_DIR)).toBe(path.resolve(paths.db));
    expect(() => assertIsolated({ root: paths.root, db: paths.db, audio: paths.audio }, REAL_DATA)).not.toThrow();
    expect(path.resolve(paths.db).startsWith(path.resolve(REPO_ROOT, "data-mock"))).toBe(true);
    // everything the mock launcher blocks is still blocked or replaced here, except the two the demo needs on purpose
    for (const name of BLOCKED_ENV.filter((n) => !["DEMO_USER_PASSWORD", "DEMO_SHOW_CREDENTIALS", "MFA_ENCRYPTION_KEY"].includes(n))) expect(env[name], name).toBe("");
  });

  it("only talks to this computer: a loopback guard is preloaded and the AI is the local stand-in", () => {
    expect(env.NODE_OPTIONS).toContain("loopback-only.cjs");
    expect(env.NODE_OPTIONS).not.toContain("--inspect");
    expect(env.GOOGLE_GEMINI_BASE_URL).toBe(`http://127.0.0.1:${DEFAULT_STANDIN_PORT}`);
    expect(env.NODE_ENV).toBe("development");
    expect(env.APP_BASE_URL).toBe(`http://demo.localhost:${DEFAULT_DEV_PORT}`); // its own cookie jar, apart from the real app on localhost
  });

  it("makes a demo password the app accepts, typeable, and different each time", () => {
    for (let i = 0; i < 20; i++) {
      const generated = generateDevDemoSecrets();
      expect(passwordProblem(generated.demoPassword, generated.demoEmail), generated.demoPassword).toBeNull();
      expect(generated.demoPassword).toMatch(/^[A-HJ-NP-Za-km-z2-9]{16}$/); // no 0/O/1/l/I
      expect(generated.demoPassword).not.toBe(secrets.demoPassword);
    }
    expect(readablePassword(24)).toHaveLength(24);
    expect(secrets.ownerPassword).not.toBe(secrets.demoPassword);
    expect(secrets.ownerEmail).not.toBe(secrets.demoEmail); // the demo account is never the owner account
  });
});
