import Database from "better-sqlite3";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isProtectedApi } from "@/lib/auth-routes";
import { migrate, MIGRATION_COUNT, schemaVersion } from "@/server/db/migrate";
import { resetConfigForTests } from "@/server/config";
import { securityWarnings } from "@/server/security/startup-checks";
import { hashPassword } from "@/server/auth/password";
import { cookieIsSecure, sessionCookie } from "@/server/auth/service";
import { body, call, seedMember, seedOrganization } from "./harness";
import { memoryDb, testConfig } from "./helpers";

const h = vi.hoisted(() => ({ db: undefined as unknown as Database.Database }));
vi.mock("@/server/db/client", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/server/db/client")>()), getDb: () => h.db }));
vi.mock("@/server/auth/password", async (importOriginal) => (await import("./helpers")).withFastPasswords(await importOriginal<typeof import("@/server/auth/password")>()));

import * as healthRoute from "@/app/api/health/route";
import * as loginRoute from "@/app/api/auth/login/route";
import * as meRoute from "@/app/api/auth/me/route";
import * as logoutRoute from "@/app/api/auth/logout/route";
import { proxy } from "@/proxy";

describe("the health check", () => {
  beforeEach(() => {
    h.db = memoryDb();
  });

  it("is public: it needs no session, and the request gate lets exactly that one path through", () => {
    expect(isProtectedApi("/api/health")).toBe(false);
    for (const path of ["/api/health/", "/api/health/deep", "/api/healthz", "/api/health.json", "/api/stats", "/api/ask"]) expect(isProtectedApi(path), path).toBe(true);

    const gate = proxy(new NextRequest("http://localhost:3000/api/health"));
    expect(gate.status).toBe(200); // NextResponse.next(): not the 401 other API paths get without a session
    expect(proxy(new NextRequest("http://localhost:3000/api/stats")).status).toBe(401);
  });

  it("says ok (200) when the database works and is at the schema this version expects", async () => {
    const res = await call(healthRoute.GET, "/api/health");
    expect(res.status).toBe(200);
    expect(await body(res)).toEqual({ status: "ok", checks: { database: "ok" } });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("answers HEAD with the same status and no body", async () => {
    const res = await call(healthRoute.HEAD, "/api/health", { method: "HEAD" });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("says unavailable (503) when the database is behind the app's schema (half-migrated), and when it can't be used at all", async () => {
    const behind = new Database(":memory:");
    migrate(behind, MIGRATION_COUNT - 1);
    expect(schemaVersion(behind)).toBe(MIGRATION_COUNT - 1);
    h.db = behind;
    const res = await call(healthRoute.GET, "/api/health");
    expect(res.status).toBe(503);
    expect(await body(res)).toEqual({ status: "unavailable", checks: { database: "failing" } });
    expect((await call(healthRoute.HEAD, "/api/health", { method: "HEAD" })).status).toBe(503);

    const closed = memoryDb();
    closed.close();
    h.db = closed;
    const broken = await call(healthRoute.GET, "/api/health");
    expect(broken.status).toBe(503);
    expect(await body(broken)).toEqual({ status: "unavailable", checks: { database: "failing" } });
  });

  it("tells an anonymous caller nothing else: no version, path, count, setting or error text", async () => {
    for (const db of [memoryDb(), (() => { const d = memoryDb(); d.close(); return d; })()]) {
      h.db = db;
      const text = await (await call(healthRoute.GET, "/api/health")).text();
      expect(Object.keys(JSON.parse(text)).sort()).toEqual(["checks", "status"]);
      expect(text).not.toMatch(/sqlite|kb\.|\.db|data[\\/]|version|schema|migration|error|at |Error|users|\d{3,}/i);
    }
  });

  it("is a read-only check: it changes nothing in the database", async () => {
    const db = memoryDb();
    h.db = db;
    seedMember(db, seedOrganization(db, "Acme"), "a@acme.test", "owner");
    const before = JSON.stringify([db.prepare("SELECT COUNT(*) AS n FROM users").get(), db.prepare("SELECT COUNT(*) AS n FROM auth_sessions").get(), db.prepare("SELECT COUNT(*) AS n FROM audit_log").get()]);
    for (let i = 0; i < 5; i++) await call(healthRoute.GET, "/api/health");
    expect(JSON.stringify([db.prepare("SELECT COUNT(*) AS n FROM users").get(), db.prepare("SELECT COUNT(*) AS n FROM auth_sessions").get(), db.prepare("SELECT COUNT(*) AS n FROM audit_log").get()])).toBe(before);
  });
});

describe("the session cookie", () => {
  const expires = new Date("2030-01-01T00:00:00.000Z");

  describe("cookieIsSecure", () => {
    it.each([
      // [APP_BASE_URL, request URL, NODE_ENV, secure?]
      ["https://kb.example.com", undefined, "production", true],
      ["https://kb.example.com", "http://localhost:3000/x", "development", true], // the configured address is https: believe it
      ["http://localhost:3000", "https://kb.example.com/api/auth/login", "production", true], // the request itself arrived over https
      ["http://localhost:3000", "http://kb.example.com/api/auth/login", "production", true], // a production build on a real host: forgotten APP_BASE_URL must not downgrade it
      ["http://localhost:3000", undefined, "production", false], // `next start` tried out on this computer
      ["http://localhost:3000", "http://localhost:3000/api/auth/login", "production", false],
      ["http://localhost:3000", "http://127.0.0.1:3000/api/auth/login", "production", false],
      ["http://localhost:3000", "http://[::1]:3000/x", "production", false],
      ["http://localhost:3000", "http://192.168.1.20:3000/x", "production", false], // another device on the home network
      ["http://localhost:3000", "http://10.0.0.5:3000/x", "production", false],
      ["http://localhost:3000", "http://172.20.1.1:3000/x", "production", false],
      ["http://localhost:3000", "http://172.32.1.1:3000/x", "production", true], // 172.32 is not private
      ["http://localhost:3000", "http://localhost:3000/x", "development", false], // `next dev` over http must still sign in
      ["http://localhost:3000", "http://kb.example.com/x", "development", false],
      ["http://localhost:3000", "http://localhost:3000/x", "test", false],
    ])("APP_BASE_URL=%s request=%s NODE_ENV=%s -> Secure: %s", (base, request, env, expected) => {
      expect(cookieIsSecure(base, request, env)).toBe(expected);
    });
  });

  it("is HttpOnly, SameSite=Lax, path /, expires with the session, and keeps its name so every existing sign-in still works", () => {
    const cookie = sessionCookie("token-value", expires, new Request("http://localhost:3000/api/auth/login"));
    expect(cookie).toMatchObject({ name: "kb_session", value: "token-value", httpOnly: true, sameSite: "lax", path: "/", expires });
    expect(cookie.secure).toBe(false); // test environment, local address
    // Never Strict (the Drive/OneDrive redirect comes back by a cross-site navigation) and never script-readable.
    expect(cookie.sameSite).not.toBe("strict");
    expect(cookie.httpOnly).toBe(true);
  });

  it("is marked Secure when the request came over https", () => {
    expect(sessionCookie("t", expires, new Request("https://kb.example.com/api/auth/login")).secure).toBe(true);
  });

  describe("on the wire", () => {
    let db: Database.Database;
    beforeEach(async () => {
      db = memoryDb();
      h.db = db;
      resetConfigForTests();
      const identity = (await import("@/server/auth/identity")).IdentityRepository;
      const repo = new identity(db);
      const user = repo.createUser({ email: "ana@acme.test", passwordHash: await hashPassword("a long and unusual passphrase", { N: 1024, r: 8, p: 1 }) });
      repo.addMember(seedOrganization(db, "Acme"), user.id, "owner");
    });
    afterEach(() => resetConfigForTests());

    it("sign-in sets one HttpOnly, SameSite=Lax cookie, never cached, and the body never contains the token", async () => {
      const res = await call(loginRoute.POST, "/api/auth/login", { method: "POST", json: { email: "ana@acme.test", password: "a long and unusual passphrase" } });
      expect(res.status).toBe(200);
      const header = res.headers.get("set-cookie")!;
      expect(header).toMatch(/^kb_session=[A-Za-z0-9_-]{20,};/);
      expect(header).toMatch(/;\s*HttpOnly/i);
      expect(header).toMatch(/;\s*SameSite=lax/i);
      expect(header).toMatch(/;\s*Path=\//i);
      expect(header).toMatch(/;\s*Expires=/i);
      expect(header).not.toMatch(/Secure/i); // a local http address
      expect(res.headers.get("cache-control")).toBe("no-store");
      const token = header.split(";")[0]!.split("=")[1]!;
      expect(JSON.stringify(await body(res))).not.toContain(token);
      // Only a hash of the token is stored.
      expect(JSON.stringify(db.prepare("SELECT * FROM auth_sessions").all())).not.toContain(token);
    });

    it("sign-in over https (or a production server on a real host) adds Secure", async () => {
      const secure = await (async () => {
        const request = new Request("https://kb.example.com/api/auth/login", { method: "POST", headers: { "content-type": "application/json", origin: "https://kb.example.com", host: "kb.example.com" }, body: JSON.stringify({ email: "ana@acme.test", password: "a long and unusual passphrase" }) });
        return (loginRoute.POST as unknown as (r: Request, c: { params: Promise<never> }) => Promise<Response>)(request, { params: Promise.resolve({} as never) });
      })();
      expect(secure.status).toBe(200);
      expect(secure.headers.get("set-cookie")).toMatch(/;\s*Secure/i);
    });

    it("signing out ends the session on the server, not just in the browser, and the old cookie stops working", async () => {
      const ana = seedMember(db, (db.prepare("SELECT id FROM organizations WHERE name = 'Acme'").get() as { id: string }).id, "ana@acme.test", "owner");
      expect((await call(meRoute.GET, "/api/auth/me", { cookie: ana.cookie })).status).toBe(200);
      const out = await call(logoutRoute.POST, "/api/auth/logout", { method: "POST", cookie: ana.cookie });
      expect(out.status).toBe(303); // back to the landing page
      expect(out.headers.get("set-cookie")).toMatch(/kb_session=;|kb_session=.*Max-Age=0|kb_session=.*Expires=Thu, 01 Jan 1970/i);
      expect((await call(meRoute.GET, "/api/auth/me", { cookie: ana.cookie })).status).toBe(401); // replaying the old cookie fails
    });
  });
});

describe("startup warnings (names a weak setting, never a value)", () => {
  const good = { APP_BASE_URL: "https://kb.example.com", DEMO_USER_PASSWORD: undefined, DEMO_SHOW_CREDENTIALS: false, TRUSTED_PROXY_HOPS: 1, MFA_ENCRYPTION_KEY: "set", RATE_LIMITS_DISABLED: false };

  it("a sound production configuration produces no warnings", () => {
    expect(securityWarnings(good, "production")).toEqual([]);
  });

  it("warns about each weak setting on its own", () => {
    expect(securityWarnings({ ...good, APP_BASE_URL: "http://kb.example.com" }, "production").join()).toMatch(/APP_BASE_URL/);
    expect(securityWarnings({ ...good, DEMO_USER_PASSWORD: "x", DEMO_SHOW_CREDENTIALS: true }, "production").join()).toMatch(/demo sign-in/);
    expect(securityWarnings({ ...good, TRUSTED_PROXY_HOPS: 0 }, "production").join()).toMatch(/TRUSTED_PROXY_HOPS/);
    expect(securityWarnings({ ...good, MFA_ENCRYPTION_KEY: undefined }, "production").join()).toMatch(/MFA_ENCRYPTION_KEY/);
    expect(securityWarnings({ ...good, RATE_LIMITS_DISABLED: true }, "production").join()).toMatch(/RATE_LIMITS_DISABLED/);
  });

  it("is quiet about production-only matters on a developer's computer (but still mentions a missing MFA key and disabled limits)", () => {
    const local = { ...good, APP_BASE_URL: "http://localhost:3000", TRUSTED_PROXY_HOPS: 0, DEMO_USER_PASSWORD: "x", DEMO_SHOW_CREDENTIALS: true };
    expect(securityWarnings(local, "development")).toEqual([]);
    expect(securityWarnings({ ...local, MFA_ENCRYPTION_KEY: undefined, RATE_LIMITS_DISABLED: true }, "development")).toHaveLength(2);
  });

  it("never prints a secret, a key, a password or an address", () => {
    const secrets = { ...good, APP_BASE_URL: "http://secret-host.internal", DEMO_USER_PASSWORD: "hunter2-demo", DEMO_SHOW_CREDENTIALS: true, TRUSTED_PROXY_HOPS: 0, MFA_ENCRYPTION_KEY: "key-material-123" };
    const text = securityWarnings({ ...secrets, RATE_LIMITS_DISABLED: true }, "production").join("\n");
    expect(text.length).toBeGreaterThan(0);
    for (const secret of ["secret-host.internal", "hunter2-demo", "key-material-123"]) expect(text).not.toContain(secret);
  });

  it("is wired into startup as log lines, and can never stop the server from starting", async () => {
    const fs = await import("node:fs");
    const source = fs.readFileSync("src/instrumentation-node.ts", "utf8");
    expect(source).toMatch(/securityWarnings\(/);
    expect(source).toMatch(/console\.warn\(`\[security\]/);
    const call = source.slice(source.indexOf("securityWarnings("), source.indexOf("securityWarnings(") + 400);
    expect(call).not.toMatch(/throw|process\.exit/);
    expect(testConfig().MFA_ENCRYPTION_KEY).toBeUndefined(); // (the test configuration has no key, so tests never depend on one)
  });
});

describe("migration 16 (the upgrade of a database that is live today)", () => {
  /** A database exactly as version 15 of the app left it, with accounts, sessions and data that must survive. */
  async function v15Db(): Promise<Database.Database> {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    migrate(db, 15);
    const hash = await hashPassword("abcd", { N: 1024, r: 8, p: 1 }); // a 4-character password, allowed until now
    db.prepare("INSERT INTO organizations (id, name, slug) VALUES ('o-acme', 'Acme', 'acme')").run();
    db.prepare("INSERT INTO users (id, email, password_hash, is_platform_admin) VALUES ('u-owner', 'owner@acme.test', ?, 1), ('u-member', 'member@acme.test', ?, 0)").run(hash, hash);
    db.prepare("INSERT INTO memberships (org_id, user_id, role) VALUES ('o-acme', 'u-owner', 'owner'), ('o-acme', 'u-member', 'member')").run();
    db.prepare("INSERT INTO auth_sessions (token_hash, email, user_id, org_id, expires_at) VALUES ('hash-1', 'owner@acme.test', 'u-owner', 'o-acme', '2999-01-01T00:00:00.000Z'), ('hash-2', 'member@acme.test', 'u-member', 'o-acme', '2999-01-01T00:00:00.000Z')").run();
    db.prepare("INSERT INTO documents (id, org_id, filename, mime_type, size_bytes, status) VALUES ('d1', 'o-acme', 'f.pdf', 'application/pdf', 10, 'ready')").run();
    return db;
  }
  const dump = (db: Database.Database, sql: string) => JSON.stringify(db.prepare(sql).all());

  it("is the last step, and adds only what two-step verification and the reminder need", async () => {
    const db = await v15Db();
    expect(schemaVersion(db)).toBe(15);
    const tablesBefore = (db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as { name: string }[]).map((t) => t.name);
    migrate(db);
    expect(schemaVersion(db)).toBe(MIGRATION_COUNT);
    expect(MIGRATION_COUNT).toBeGreaterThanOrEqual(16);
    const tablesAfter = (db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as { name: string }[]).map((t) => t.name);
    expect(tablesAfter.filter((t) => !tablesBefore.includes(t))).toEqual(expect.arrayContaining(["mfa_challenges", "mfa_recovery_codes", "user_mfa"]));
    expect(tablesBefore.filter((t) => !tablesAfter.includes(t))).toEqual([]); // nothing was removed
  });

  it("changes no existing row: every account keeps its password hash, role and flags; every session, document and membership is as it was", async () => {
    const db = await v15Db();
    const before = {
      users: dump(db, "SELECT id, email, password_hash, is_platform_admin, status, must_change_password, temp_password_expires_at, password_changed_at, created_at FROM users ORDER BY id"),
      sessions: dump(db, "SELECT * FROM auth_sessions ORDER BY token_hash"),
      memberships: dump(db, "SELECT * FROM memberships ORDER BY user_id"),
      documents: dump(db, "SELECT * FROM documents"),
      orgs: dump(db, "SELECT * FROM organizations"),
    };
    migrate(db);
    expect(dump(db, "SELECT id, email, password_hash, is_platform_admin, status, must_change_password, temp_password_expires_at, password_changed_at, created_at FROM users ORDER BY id")).toBe(before.users);
    expect(dump(db, "SELECT * FROM auth_sessions ORDER BY token_hash")).toBe(before.sessions);
    expect(dump(db, "SELECT * FROM memberships ORDER BY user_id")).toBe(before.memberships);
    expect(dump(db, "SELECT * FROM documents")).toBe(before.documents);
    expect(dump(db, "SELECT * FROM organizations")).toBe(before.orgs);
  });

  it("starts everyone with NO two-step verification and an unchecked password (so nobody is reminded, blocked or asked for a code until they choose)", async () => {
    const db = await v15Db();
    migrate(db);
    expect(db.prepare("SELECT COUNT(*) AS n FROM user_mfa").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM mfa_recovery_codes").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM mfa_challenges").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM users WHERE password_policy_ok IS NOT NULL").get()).toEqual({ n: 0 });
  });

  it("an old session still resolves to its person after the upgrade, and an old 4-character password still verifies", async () => {
    const db = await v15Db();
    migrate(db);
    const { AuthService } = await import("@/server/auth/service");
    const service = new AuthService(db, testConfig(), { N: 1024, r: 8, p: 1 });
    expect((await service.authenticate("owner@acme.test", "abcd"))?.id).toBe("u-owner"); // the 4-character password still signs in
    expect(await service.authenticate("owner@acme.test", "abce")).toBeNull();
    expect(db.prepare("SELECT COUNT(*) AS n FROM auth_sessions WHERE token_hash IN ('hash-1','hash-2')").get()).toEqual({ n: 2 });
  });

  it("is safe to run again, and the constraints refuse nonsense (a half-enabled secret, an unknown status, a policy flag of 2)", async () => {
    const db = await v15Db();
    migrate(db);
    migrate(db); // a second start does nothing
    expect(schemaVersion(db)).toBe(MIGRATION_COUNT);
    const fails = (sql: string) => {
      try {
        db.exec(sql);
        return false;
      } catch {
        return true;
      }
    };
    expect(fails("INSERT INTO user_mfa (user_id, secret_sealed, status) VALUES ('u-owner', x'01', 'enabled')")).toBe(true); // enabled without a time
    expect(fails("INSERT INTO user_mfa (user_id, secret_sealed, status, enabled_at) VALUES ('u-owner', x'01', 'pending', '2026-01-01T00:00:00.000Z')")).toBe(true);
    expect(fails("INSERT INTO user_mfa (user_id, secret_sealed, status) VALUES ('u-owner', x'01', 'weird')")).toBe(true);
    expect(fails("INSERT INTO user_mfa (user_id, secret_sealed, status) VALUES ('nobody', x'01', 'pending')")).toBe(true); // foreign key
    expect(fails("UPDATE users SET password_policy_ok = 2")).toBe(true);
    expect(fails("INSERT INTO user_mfa (user_id, secret_sealed, status) VALUES ('u-owner', x'01', 'pending')")).toBe(false);
  });

  it("the two-step data goes with the account when it is deleted (nothing is left behind)", async () => {
    const db = await v15Db();
    migrate(db);
    db.prepare("INSERT INTO user_mfa (user_id, secret_sealed, status) VALUES ('u-member', x'01', 'pending')").run();
    db.prepare("INSERT INTO mfa_recovery_codes (user_id, code_hash) VALUES ('u-member', 'h')").run();
    db.prepare("INSERT INTO mfa_challenges (token_hash, user_id, org_id, expires_at) VALUES ('t', 'u-member', 'o-acme', '2999-01-01T00:00:00.000Z')").run();
    db.prepare("DELETE FROM memberships WHERE user_id = 'u-member'").run();
    db.prepare("DELETE FROM users WHERE id = 'u-member'").run();
    for (const table of ["user_mfa", "mfa_recovery_codes", "mfa_challenges"]) expect(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get(), table).toEqual({ n: 0 });
  });
});
