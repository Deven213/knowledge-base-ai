import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ensureBootstrap } from "@/server/auth/bootstrap";
import { demoCredentialsToShow } from "@/server/auth/demo";
import { getConfig, resetConfigForTests } from "@/server/config";
import { body, call, FAST_PASSWORDS, seedMember, seedOrganization } from "./harness";
import { memoryDb } from "./helpers";

const h = vi.hoisted(() => ({ db: undefined as unknown as Database.Database }));
vi.mock("@/server/db/client", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/server/db/client")>()), getDb: () => h.db }));
vi.mock("@/server/features/service", async () => {
  const { FEATURES } = await import("@/lib/features");
  return {
    getFeatureFlags: () => FEATURES.map((f) => ({ key: f.key, name: f.name, available: true })),
    isFeatureEnabled: () => true,
    getFeatureAvailability: () => ({}),
    getFeatureFlagService: () => ({}),
    defaultFeatureFlags: () => [],
  };
});

import * as demoRoute from "@/app/api/auth/demo/route";
import * as loginRoute from "@/app/api/auth/login/route";
import * as logoutRoute from "@/app/api/auth/logout/route";
import * as meRoute from "@/app/api/auth/me/route";
import * as documentsRoute from "@/app/api/documents/route";
import * as platformOrganizationsRoute from "@/app/api/platform/organizations/route";

// The sign-in page's "Try Demo Account" panel. What it shows has to be (1) switched on deliberately, (2) the account's REAL credentials,
// from the server's environment, never from source code, and (3) an account that is not a Super Admin and sees no customer's data.

const DEMO_ENV = { DEMO_USER_EMAIL: "Demo.Visitor@example.test", DEMO_USER_PASSWORD: "a-public-demo-pass-2026", DEMO_SHOW_CREDENTIALS: "true" };
const DEMO_KEYS = Object.keys(DEMO_ENV);
const cookieOf = (res: Response) => (res.headers.get("set-cookie") ?? "").split(";")[0]!;

let db: Database.Database;
const setEnv = (env: Record<string, string | undefined>) => {
  for (const k of DEMO_KEYS) delete process.env[k];
  for (const [k, v] of Object.entries(env)) if (v !== undefined) process.env[k] = v;
  resetConfigForTests();
};
const bootstrapDemo = () =>
  ensureBootstrap(db, { BOOTSTRAP_OWNER_EMAIL: undefined, BOOTSTRAP_OWNER_PASSWORD: undefined, BOOTSTRAP_OWNER_NAME: undefined, DEMO_USER_EMAIL: getConfig().DEMO_USER_EMAIL, DEMO_USER_PASSWORD: getConfig().DEMO_USER_PASSWORD }, FAST_PASSWORDS);

beforeAll(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
beforeEach(() => {
  db = memoryDb();
  h.db = db;
});
afterAll(() => {
  setEnv({});
  vi.restoreAllMocks();
});

describe("what the sign-in page may show", () => {
  const config = (over: Partial<Record<"DEMO_SHOW_CREDENTIALS" | "DEMO_USER_EMAIL" | "DEMO_USER_PASSWORD", unknown>>) =>
    ({ DEMO_SHOW_CREDENTIALS: false, DEMO_USER_EMAIL: "demo@knowledgebase.ai", DEMO_USER_PASSWORD: undefined, ...over }) as Parameters<typeof demoCredentialsToShow>[0];

  it("shows nothing by default: there is no built-in demo account and no built-in password", () => {
    setEnv({});
    expect(demoCredentialsToShow(getConfig())).toBeNull();
    expect(getConfig().DEMO_USER_PASSWORD).toBeUndefined();
  });

  it("needs BOTH a password (which creates the account) and the explicit show switch", () => {
    expect(demoCredentialsToShow(config({ DEMO_USER_PASSWORD: "x-a-real-password" }))).toBeNull(); // account exists, not asked to show it
    expect(demoCredentialsToShow(config({ DEMO_SHOW_CREDENTIALS: true }))).toBeNull(); // asked to show, but no password: never an invented one
    expect(demoCredentialsToShow(config({ DEMO_SHOW_CREDENTIALS: true, DEMO_USER_PASSWORD: "" }))).toBeNull();
    expect(demoCredentialsToShow(config({ DEMO_SHOW_CREDENTIALS: true, DEMO_USER_PASSWORD: "x-a-real-password" }))).toEqual({ email: "demo@knowledgebase.ai", password: "x-a-real-password" });
  });

  it("returns exactly what the environment holds (the address in its normal lower-case form)", () => {
    setEnv(DEMO_ENV);
    expect(demoCredentialsToShow(getConfig())).toEqual({ email: "demo.visitor@example.test", password: "a-public-demo-pass-2026" });
  });

  it("has no password, and no demo address, written into the sign-in page or its components", () => {
    const root = process.cwd();
    for (const file of ["src/app/login/page.tsx", "src/components/auth/DemoAccountPanel.tsx", "src/components/auth/LoginForm.tsx", "src/server/auth/demo.ts"]) {
      const source = fs.readFileSync(path.join(root, file), "utf8");
      expect(source, file).not.toMatch(/password\s*[:=]\s*["'`][^"'`$\s]{6,}["'`]/i);
      expect(source, file).not.toMatch(/@knowledgebase\.ai|@mock\.test|@example\./);
    }
    const config = fs.readFileSync(path.join(root, "src/server/config.ts"), "utf8");
    expect(config).not.toMatch(/DEMO_USER_PASSWORD:[^\n]*\.default\(/); // no fallback password
  });
});

describe("the credentials the page shows really sign in", () => {
  it("signs in through the normal password sign-in, to the demo's own workspace, as a person with no Super Admin power", async () => {
    setEnv(DEMO_ENV);
    const customers = seedOrganization(db, "Acme");
    seedMember(db, customers, "owner@acme.test", "owner");
    db.prepare("INSERT INTO documents (id, org_id, filename, mime_type, size_bytes, status) VALUES ('secret-doc', ?, 'Acme secrets.txt', 'text/plain', 1, 'ready')").run(customers);
    expect((await bootstrapDemo()).demo).toBe("created");

    const shown = demoCredentialsToShow(getConfig())!; // exactly what the sign-in page renders
    const res = await call(loginRoute.POST, "/api/auth/login", { method: "POST", json: { email: shown.email, password: shown.password } });
    expect(res.status).toBe(200);
    const cookie = cookieOf(res);

    const me = await body<{ organization: { name: string; role: string }; organizations: unknown[]; user: { isPlatformAdmin: boolean } }>(await call(meRoute.GET, "/api/auth/me", { cookie }));
    expect(me.organization.name).toBe("Demo workspace");
    expect(me.organizations).toHaveLength(1);
    expect(me.user.isPlatformAdmin).toBe(false);

    // It cannot reach the Super Admin console, and no customer's document is visible to it.
    expect((await call(platformOrganizationsRoute.GET, "/api/platform/organizations", { cookie })).status).toBe(403);
    const docs = JSON.stringify(await body(await call(documentsRoute.GET, "/api/documents", { cookie })));
    expect(docs).not.toContain("Acme secrets");
  });

  it("is rejected with the wrong password, like any other account", async () => {
    setEnv(DEMO_ENV);
    await bootstrapDemo();
    const shown = demoCredentialsToShow(getConfig())!;
    const res = await call(loginRoute.POST, "/api/auth/login", { method: "POST", json: { email: shown.email, password: `${shown.password}-wrong` } });
    expect(res.status).toBe(401);
  });

  it("does not exist, and cannot be signed in to, when it is not switched on", async () => {
    setEnv({ DEMO_USER_EMAIL: DEMO_ENV.DEMO_USER_EMAIL, DEMO_USER_PASSWORD: DEMO_ENV.DEMO_USER_PASSWORD }); // password set, but not shown
    await bootstrapDemo();
    const form = new FormData();
    form.append("redirect", "/admin");
    expect((await call(demoRoute.POST, "/api/auth/demo", { method: "POST", form })).status).toBe(404); // the one-step button is off too
    setEnv({});
    expect((await bootstrapDemo()).demo).toBe("disabled");
  });
});

describe("the redirect after a plain form post", () => {
  it("goes to a path, so it stays on whatever address the browser used (not the host the server is bound to)", async () => {
    setEnv(DEMO_ENV);
    await bootstrapDemo();
    const form = new FormData();
    form.append("redirect", "/chat");
    // The request URL here is a bind address (127.0.0.1), the way a server behind a proxy or started with -H sees itself.
    const request = new Request("http://127.0.0.1:3500/api/auth/demo", { method: "POST", body: form, headers: { origin: "http://demo.localhost:3500", host: "demo.localhost:3500" } });
    const res = await (demoRoute.POST as (r: Request) => Promise<Response>)(request);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/chat");
    expect(res.headers.get("set-cookie")).toMatch(/^kb_session=/);

    const out = await (logoutRoute.POST as (r: Request) => Promise<Response>)(new Request("http://127.0.0.1:3500/api/auth/logout", { method: "POST", headers: { cookie: cookieOf(res) } }));
    expect(out.status).toBe(303);
    expect(out.headers.get("location")).toBe("/");
  });

  it("still refuses an unsafe redirect target", async () => {
    setEnv(DEMO_ENV);
    await bootstrapDemo();
    for (const bad of ["https://evil.example/", "//evil.example", "/\\evil.example"]) {
      const form = new FormData();
      form.append("redirect", bad);
      const res = await call(demoRoute.POST, "/api/auth/demo", { method: "POST", form });
      expect(res.status).toBe(303);
      expect(res.headers.get("location")).toBe("/admin");
    }
  });
});
