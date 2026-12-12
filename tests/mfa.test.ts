import { randomBytes } from "node:crypto";
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetConfigForTests } from "@/server/config";
import { IdentityRepository } from "@/server/auth/identity";
import { MfaService } from "@/server/auth/mfa";
import { MfaCrypto, MfaCryptoError } from "@/server/auth/mfa-crypto";
import { mfaManageThrottle, mfaThrottle } from "@/server/auth/throttle";
import { base32Decode, stepAt, totpForStep } from "@/server/auth/totp";
import { resetRateLimitsForTests } from "@/server/security/rate-limit";
import { body, call, seedMember, seedOrganization, type Seeded } from "./harness";
import { memoryDb } from "./helpers";

const h = vi.hoisted(() => ({ db: undefined as unknown as Database.Database }));
vi.mock("@/server/db/client", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/server/db/client")>()), getDb: () => h.db }));
vi.mock("@/server/auth/password", async (importOriginal) => (await import("./helpers")).withFastPasswords(await importOriginal<typeof import("@/server/auth/password")>()));

import * as loginRoute from "@/app/api/auth/login/route";
import * as meRoute from "@/app/api/auth/me/route";
import * as mfaStatusRoute from "@/app/api/auth/mfa/route";
import * as disableRoute from "@/app/api/auth/mfa/disable/route";
import * as enableRoute from "@/app/api/auth/mfa/enable/route";
import * as recoveryRoute from "@/app/api/auth/mfa/recovery-codes/route";
import * as setupRoute from "@/app/api/auth/mfa/setup/route";
import * as verifyRoute from "@/app/api/auth/mfa/verify/route";
import * as platformMfaRoute from "@/app/api/platform/users/[userId]/mfa/route";
import { hashPassword } from "@/server/auth/password";

const PASSWORD = "a long and unusual passphrase";
const KEY_A = randomBytes(32).toString("base64");
const KEY_B = randomBytes(32).toString("base64");

let db: Database.Database;
let identity: IdentityRepository;
let counter = 0;
let orgId: string;
let admin: Seeded;

const setKey = (key: string | undefined) => {
  if (key) process.env.MFA_ENCRYPTION_KEY = key;
  else delete process.env.MFA_ENCRYPTION_KEY;
  resetConfigForTests();
};
const cookieFrom = (res: Response) => (res.headers.get("set-cookie") ?? "").split(";")[0]!;
const rows = (sql: string, ...args: unknown[]) => db.prepare(sql).all(...args) as Record<string, unknown>[];
const count = (table: string, where = "1=1") => (db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).get() as { n: number }).n;
const audit = (action: string) => rows("SELECT actor_email, outcome, details FROM audit_log WHERE action = ?", action);

/** A person with a real password and a real signed-in session (like the ones that exist in production today). */
async function person(role: "owner" | "admin" | "member" | "viewer" = "member", options: { platformAdmin?: boolean } = {}) {
  const email = `person-${++counter}@acme.test`;
  const user = identity.createUser({ email, passwordHash: await hashPassword(PASSWORD, { N: 1024, r: 8, p: 1 }), isPlatformAdmin: options.platformAdmin });
  identity.addMember(orgId, user.id, role);
  const seeded = seedMember(db, orgId, email, role);
  mfaThrottle.clear([`acct:${email}`]);
  mfaManageThrottle.clear([`acct:${email}`]);
  return { ...seeded, email, userId: user.id };
}

const login = (email: string, password = PASSWORD, extra: Record<string, unknown> = {}) => call(loginRoute.POST, "/api/auth/login", { method: "POST", json: { email, password, ...extra } });
const verify = (challenge: string, code: string, headers?: Record<string, string>) => call(verifyRoute.POST, "/api/auth/mfa/verify", { method: "POST", json: { challenge, code }, headers });
const setup = (cookie: string, currentPassword = PASSWORD) => call(setupRoute.POST, "/api/auth/mfa/setup", { method: "POST", cookie, json: { currentPassword } });
const enable = (cookie: string, code: string) => call(enableRoute.POST, "/api/auth/mfa/enable", { method: "POST", cookie, json: { code } });
const me = (cookie: string) => call(meRoute.GET, "/api/auth/me", { cookie });
const codeNow = (secret: string, offsetSteps = 0) => totpForStep(base32Decode(secret), stepAt(Date.now()) + offsetSteps);
/** Moves the clock on so the next 30-second step's code is newer than any already accepted (only Date is faked: scrypt and SQLite are real). */
const tick = (seconds = 31) => vi.setSystemTime(Date.now() + seconds * 1000);

/** Turns two-step verification on the way a person does, and returns what they were shown. */
async function enrol(who: { cookie: string }) {
  const started = await setup(who.cookie);
  expect(started.status).toBe(200);
  const { secret } = await body<{ secret: string; otpauthUri: string }>(started);
  const done = await enable(who.cookie, codeNow(secret));
  expect(done.status).toBe(200);
  const { recoveryCodes } = await body<{ recoveryCodes: string[] }>(done);
  tick();
  return { secret, recoveryCodes };
}

/** Password step of a sign-in for someone who has two-step verification: returns the challenge. */
async function passwordStep(email: string, extra: Record<string, unknown> = {}) {
  const res = await login(email, PASSWORD, extra);
  expect(res.status).toBe(200);
  const payload = await body<{ mfaRequired?: boolean; challenge?: string }>(res);
  return { res, payload };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  db = memoryDb();
  h.db = db;
  identity = new IdentityRepository(db);
  orgId = seedOrganization(db, "Acme");
  admin = seedMember(db, orgId, "boss@acme.test", "owner");
  setKey(KEY_A);
  resetRateLimitsForTests();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  setKey(undefined);
});

describe("turning two-step verification on", () => {
  it("is not in force until the person proves their app works, and needs the password first", async () => {
    const ana = await person();
    expect(await body(await call(mfaStatusRoute.GET, "/api/auth/mfa", { cookie: ana.cookie }))).toMatchObject({ enabled: false, setupPending: false, available: true });

    // A borrowed session without the password can't start it, and nothing is created.
    const wrong = await setup(ana.cookie, "not the password at all");
    expect(wrong.status).toBe(400);
    expect(count("user_mfa")).toBe(0);

    const started = await setup(ana.cookie);
    expect(started.status).toBe(200);
    expect(started.headers.get("cache-control")).toBe("no-store");
    const { secret, otpauthUri } = await body<{ secret: string; otpauthUri: string }>(started);
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(otpauthUri).toContain(`secret=${secret}`);
    expect(rows("SELECT status FROM user_mfa")).toEqual([{ status: "pending" }]);

    // Pending is not protection: sign-in is still password-only.
    const signedIn = await login(ana.email);
    expect(await body(signedIn)).not.toHaveProperty("mfaRequired");
    expect(signedIn.headers.get("set-cookie")).toContain("kb_session=");

    expect((await enable(ana.cookie, "000000")).status).toBe(400);
    expect(count("user_mfa", "status = 'enabled'")).toBe(0);
    expect(count("mfa_recovery_codes")).toBe(0);
  });

  it("then gives ten recovery codes once, ends the person's OTHER sign-ins, keeps this one, and is audited without any secret", async () => {
    const ana = await person();
    const elsewhere = seedMember(db, orgId, ana.email, "member").cookie; // another device that is signed in
    expect((await me(elsewhere)).status).toBe(200);

    const { secret } = await body<{ secret: string }>(await setup(ana.cookie));
    const done = await enable(ana.cookie, codeNow(secret));
    expect(done.status).toBe(200);
    const payload = await body<{ enabled: boolean; recoveryCodes: string[] }>(done);
    expect(payload.enabled).toBe(true);
    expect(payload.recoveryCodes).toHaveLength(10);
    expect(new Set(payload.recoveryCodes).size).toBe(10);
    for (const code of payload.recoveryCodes) expect(code).toMatch(/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);

    expect((await me(ana.cookie)).status).toBe(200); // the device doing this stays signed in
    expect((await me(elsewhere)).status).toBe(401); // any other does not
    expect(await body(await call(mfaStatusRoute.GET, "/api/auth/mfa", { cookie: ana.cookie }))).toMatchObject({ enabled: true, recoveryCodesRemaining: 10 });

    const log = JSON.stringify(rows("SELECT * FROM audit_log WHERE action LIKE 'auth.mfa.%'"));
    expect(audit("auth.mfa.enable")).toHaveLength(1);
    expect(log).not.toContain(secret);
    for (const code of payload.recoveryCodes) expect(log).not.toContain(code);
  });

  it("can't be turned on twice, and answers 503 (storing nothing) on a server that has no MFA_ENCRYPTION_KEY", async () => {
    const ana = await person();
    await enrol(ana);
    expect((await setup(ana.cookie)).status).toBe(409);

    setKey(undefined);
    const bob = await person();
    expect(await body(await call(mfaStatusRoute.GET, "/api/auth/mfa", { cookie: bob.cookie }))).toMatchObject({ available: false });
    const res = await setup(bob.cookie);
    expect(res.status).toBe(503);
    expect((await body<{ error: string }>(res)).error).toMatch(/MFA_ENCRYPTION_KEY/);
    expect(count("user_mfa", `user_id = '${bob.userId}'`)).toBe(0);
  });

  it("the shared demo account can't be given a second step (it would lock the public demo)", async () => {
    process.env.DEMO_USER_EMAIL = "demo@knowledgebase.ai";
    process.env.DEMO_USER_PASSWORD = "a public demo passphrase";
    resetConfigForTests();
    const demo = seedMember(db, orgId, "demo@knowledgebase.ai", "owner");
    expect((await setup(demo.cookie)).status).toBe(403);
    expect(await body(await call(mfaStatusRoute.GET, "/api/auth/mfa", { cookie: demo.cookie }))).toMatchObject({ available: false });
    delete process.env.DEMO_USER_EMAIL;
    delete process.env.DEMO_USER_PASSWORD;
  });

  it("stores the authenticator secret only sealed, bound to the account, and the recovery codes only as hashes", async () => {
    const ana = await person();
    const { secret, recoveryCodes } = await enrol(ana);
    const raw = base32Decode(secret);
    const stored = db.prepare("SELECT secret_sealed AS s FROM user_mfa WHERE user_id = ?").get(ana.userId) as { s: Buffer };
    expect(stored.s.includes(raw)).toBe(false);
    expect(stored.s.toString("latin1")).not.toContain(secret);
    const hashes = rows("SELECT code_hash FROM mfa_recovery_codes WHERE user_id = ?", ana.userId).map((r) => r.code_hash as string);
    expect(hashes).toHaveLength(10);
    for (const code of recoveryCodes) {
      expect(hashes).not.toContain(code);
      expect(hashes).not.toContain(code.replace(/-/g, ""));
    }
    for (const hash of hashes) expect(hash).toMatch(/^[0-9a-f]{64}$/);

    // A sealed secret copied into another account's row is useless there.
    const bob = await person();
    db.prepare("INSERT INTO user_mfa (user_id, secret_sealed, status, enabled_at) VALUES (?, ?, 'enabled', strftime('%Y-%m-%dT%H:%M:%fZ','now'))").run(bob.userId, stored.s);
    expect(() => new MfaService(db).verify(bob.userId, codeNow(secret, 1))).toThrow(MfaCryptoError);
  });
});

describe("signing in with two-step verification", () => {
  it("the password alone starts NO session: only a challenge, and the right code finishes the sign-in", async () => {
    const ana = await person();
    const { secret } = await enrol(ana);
    const sessionsBefore = count("auth_sessions", `user_id = '${ana.userId}'`);

    const { res, payload } = await passwordStep(ana.email, { redirect: "/admin/documents" });
    expect(payload.mfaRequired).toBe(true);
    expect(payload.challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(count("auth_sessions", `user_id = '${ana.userId}'`)).toBe(sessionsBefore);

    const finished = await verify(payload.challenge!, codeNow(secret));
    expect(finished.status).toBe(200);
    expect(await body(finished)).toMatchObject({ redirect: "/admin/documents", passwordChangeRequired: false });
    const cookie = cookieFrom(finished);
    expect(cookie).toMatch(/^kb_session=/);
    expect((await me(cookie)).status).toBe(200);
    expect(count("auth_sessions", `user_id = '${ana.userId}'`)).toBe(sessionsBefore + 1);

    // The challenge is single-use.
    expect((await verify(payload.challenge!, codeNow(secret, 1))).status).toBe(401);
  });

  it("a wrong password still gets the same generic answer, and never a challenge", async () => {
    const ana = await person();
    await enrol(ana);
    const res = await login(ana.email, "this is not the password");
    expect(res.status).toBe(401);
    expect((await body<{ error: string }>(res)).error).toBe("Invalid email or password.");
    expect(count("mfa_challenges")).toBe(0);
  });

  it("refuses a wrong code, a code that was already used, and a code for somebody else's account", async () => {
    const ana = await person();
    const bob = await person();
    const a = await enrol(ana);
    const b = await enrol(bob);

    const { payload } = await passwordStep(ana.email);
    expect((await verify(payload.challenge!, "000000")).status).toBe(401);
    expect((await verify(payload.challenge!, codeNow(b.secret))).status).toBe(401); // bob's code, ana's sign-in
    const ok = await verify(payload.challenge!, codeNow(a.secret));
    expect(ok.status).toBe(200);

    // The very same code, replayed on a fresh sign-in inside its validity window, is refused: a stolen code is worth nothing.
    const again = await passwordStep(ana.email);
    expect((await verify(again.payload.challenge!, codeNow(a.secret))).status).toBe(401);
    tick();
    expect((await verify(again.payload.challenge!, codeNow(a.secret))).status).toBe(200); // the next code is fine
    expect(audit("auth.mfa.verify_failed").length).toBeGreaterThanOrEqual(3);
  });

  it("five wrong codes end that sign-in for good, even if the sixth is right", async () => {
    const ana = await person();
    const { secret } = await enrol(ana);
    const { payload } = await passwordStep(ana.email);
    for (let i = 0; i < 4; i++) {
      const res = await verify(payload.challenge!, "111111");
      expect(res.status).toBe(401);
      expect((await body<{ code: string }>(res)).code).toBe("mfa_invalid_code");
    }
    const fifth = await verify(payload.challenge!, "111111");
    expect((await body<{ code: string }>(fifth)).code).toBe("mfa_challenge_expired");
    expect(count("mfa_challenges")).toBe(0);
    const late = await verify(payload.challenge!, codeNow(secret));
    expect(late.status).toBe(401);
    expect(late.headers.get("set-cookie")).toBeNull();
  });

  it("limits wrong codes per account across fresh sign-ins (a password thief can't try codes forever)", async () => {
    const ana = await person();
    const { secret } = await enrol(ana);
    for (let attempt = 0; attempt < 5; attempt++) {
      const { payload } = await passwordStep(ana.email);
      expect((await verify(payload.challenge!, "222222")).status).toBe(401);
    }
    const { payload } = await passwordStep(ana.email);
    const blocked = await verify(payload.challenge!, codeNow(secret)); // even the right code waits out the limit
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("set-cookie")).toBeNull();
  });

  it("a challenge that has expired is refused", async () => {
    const ana = await person();
    const { secret } = await enrol(ana);
    const { payload } = await passwordStep(ana.email);
    db.prepare("UPDATE mfa_challenges SET expires_at = '2020-01-01T00:00:00.000Z'").run();
    const res = await verify(payload.challenge!, codeNow(secret));
    expect(res.status).toBe(401);
    expect((await body<{ code: string }>(res)).code).toBe("mfa_challenge_expired");
  });

  it("junk is refused cleanly, and a cross-site request never gets near the check", async () => {
    const ana = await person();
    const { secret } = await enrol(ana);
    expect((await call(verifyRoute.POST, "/api/auth/mfa/verify", { method: "POST", json: { challenge: "x" } })).status).toBe(400);
    expect((await call(verifyRoute.POST, "/api/auth/mfa/verify", { method: "POST", json: { challenge: "x", code: "123456", extra: 1 } })).status).toBe(400); // strict
    expect((await verify("not-a-real-challenge", "123456")).status).toBe(401);
    const { payload } = await passwordStep(ana.email);
    const crossSite = await verify(payload.challenge!, codeNow(secret), { origin: "https://evil.example", host: "localhost:3000" });
    expect(crossSite.status).toBe(403);
    expect(count("mfa_challenges")).toBe(1); // untouched
  });

  it("belongs to the workspace chosen at the password step, and is void if the person has since lost it", async () => {
    const other = seedOrganization(db, "Other Co");
    const ana = await person();
    identity.addMember(other, ana.userId, "member");
    const { secret } = await enrol(ana);

    const { payload } = await passwordStep(ana.email);
    const challenge = db.prepare("SELECT org_id FROM mfa_challenges").get() as { org_id: string };
    expect(challenge.org_id).toBe(orgId); // the first workspace they joined: unchanged behaviour
    const finished = await verify(payload.challenge!, codeNow(secret));
    expect(((await body<{ organization?: unknown }>(await me(cookieFrom(finished)))) as { organization: { id: string } }).organization.id).toBe(orgId);

    tick();
    const second = await passwordStep(ana.email);
    identity.removeMember(orgId, ana.userId); // removed between the two steps
    const res = await verify(second.payload.challenge!, codeNow(secret));
    expect(res.status).toBe(401);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("a disabled account can't finish a sign-in it started", async () => {
    const ana = await person();
    const { secret } = await enrol(ana);
    const { payload } = await passwordStep(ana.email);
    identity.setUserStatus(ana.userId, "disabled");
    const res = await verify(payload.challenge!, codeNow(secret));
    expect(res.status).toBe(401);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("never turns the second step off by itself: with the key missing or changed, sign-in is refused (503), not waved through", async () => {
    const ana = await person();
    const { secret } = await enrol(ana);

    for (const key of [KEY_B, undefined]) {
      setKey(key);
      const { res, payload } = await passwordStep(ana.email); // still demanded: being on is decided by the database row
      expect(payload.mfaRequired).toBe(true);
      expect(res.headers.get("set-cookie")).toBeNull();
      const refused = await verify(payload.challenge!, codeNow(secret, 1));
      expect(refused.status).toBe(503);
      expect(refused.headers.get("set-cookie")).toBeNull();
    }
    expect(count("user_mfa", "status = 'enabled'")).toBe(1); // and nothing was removed
    setKey(KEY_A);
    tick();
    const { payload } = await passwordStep(ana.email);
    expect((await verify(payload.challenge!, codeNow(secret))).status).toBe(200); // the right key brings it back
  });

  it("someone who must still change a temporary password and has two-step verification still has to give the code first", async () => {
    const ana = await person();
    const { secret } = await enrol(ana);
    identity.setTemporaryPassword(ana.userId, await hashPassword(PASSWORD, { N: 1024, r: 8, p: 1 }), new Date(Date.now() + 3600_000).toISOString());
    const { payload } = await passwordStep(ana.email);
    expect(payload.mfaRequired).toBe(true);
    const finished = await verify(payload.challenge!, codeNow(secret));
    expect(await body(finished)).toMatchObject({ redirect: "/change-password", passwordChangeRequired: true });
  });
});

describe("recovery codes (a lost phone)", () => {
  it("each works once, sends the person to the security page, is audited, and counts down", async () => {
    const ana = await person();
    const { recoveryCodes } = await enrol(ana);

    const first = await passwordStep(ana.email);
    const typed = recoveryCodes[0]!.toLowerCase().replace(/-/g, " "); // however people type it
    const res = await verify(first.payload.challenge!, typed);
    expect(res.status).toBe(200);
    expect(await body(res)).toMatchObject({ redirect: "/settings/security", usedRecoveryCode: true, recoveryCodesRemaining: 9 });
    expect(audit("auth.mfa.recovery_code.use")).toEqual([expect.objectContaining({ actor_email: ana.email, details: '{"remaining":9}' })]);
    expect(await body(await call(mfaStatusRoute.GET, "/api/auth/mfa", { cookie: cookieFrom(res) }))).toMatchObject({ recoveryCodesRemaining: 9 });

    const second = await passwordStep(ana.email);
    expect((await verify(second.payload.challenge!, recoveryCodes[0]!)).status).toBe(401); // used up
    expect((await verify(second.payload.challenge!, recoveryCodes[1]!)).status).toBe(200); // the next one is fine
  });

  it("a code made up by someone, or one with a character that can't occur, is refused", async () => {
    const ana = await person();
    await enrol(ana);
    const { payload } = await passwordStep(ana.email);
    for (const guess of ["AAAA-AAAA-AAAA", "0000-0000-0000", "ABCD-EFGH", ""]) expect((await verify(payload.challenge!, guess)).status, guess).toBe(401);
  });

  it("new codes need the password AND a code, replace the whole old set, and show the new ones once", async () => {
    const ana = await person();
    const { secret, recoveryCodes } = await enrol(ana);
    const regenerate = (currentPassword: string, code: string) => call(recoveryRoute.POST, "/api/auth/mfa/recovery-codes", { method: "POST", cookie: ana.cookie, json: { currentPassword, code } });

    expect((await regenerate("wrong password", codeNow(secret))).status).toBe(400);
    expect((await regenerate(PASSWORD, "000000")).status).toBe(400);
    expect(count("mfa_recovery_codes", "used_at IS NULL")).toBe(10);

    const res = await regenerate(PASSWORD, codeNow(secret));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const fresh = (await body<{ recoveryCodes: string[] }>(res)).recoveryCodes;
    expect(fresh).toHaveLength(10);
    expect(fresh.some((c) => recoveryCodes.includes(c))).toBe(false);
    expect(audit("auth.mfa.recovery_codes.regenerate")).toHaveLength(1);

    const { payload } = await passwordStep(ana.email);
    expect((await verify(payload.challenge!, recoveryCodes[3]!)).status).toBe(401); // the old set is dead
    expect((await verify(payload.challenge!, fresh[3]!)).status).toBe(200);
  });

  it("only a person who has two-step verification can ask for new codes", async () => {
    const ana = await person();
    const res = await call(recoveryRoute.POST, "/api/auth/mfa/recovery-codes", { method: "POST", cookie: ana.cookie, json: { currentPassword: PASSWORD, code: "123456" } });
    expect(res.status).toBe(409);
  });
});

describe("turning it off", () => {
  it("needs the password AND a code (a stolen session can't remove the protection), then ends the other sign-ins", async () => {
    const ana = await person();
    const { secret, recoveryCodes } = await enrol(ana);
    const off = (currentPassword: string, code: string) => call(disableRoute.POST, "/api/auth/mfa/disable", { method: "POST", cookie: ana.cookie, json: { currentPassword, code } });

    expect((await off(PASSWORD, "000000")).status).toBe(400);
    expect((await off("wrong password", codeNow(secret))).status).toBe(400);
    expect(count("user_mfa", "status = 'enabled'")).toBe(1);

    const other = seedMember(db, orgId, ana.email, "member").cookie;
    const res = await off(PASSWORD, recoveryCodes[0]!); // a recovery code is accepted as the proof
    expect(res.status).toBe(200);
    expect(count("user_mfa")).toBe(0);
    expect(count("mfa_recovery_codes")).toBe(0);
    expect(audit("auth.mfa.disable")).toHaveLength(1);
    expect((await me(ana.cookie)).status).toBe(200);
    expect((await me(other)).status).toBe(401);

    const plain = await login(ana.email);
    expect(await body(plain)).not.toHaveProperty("mfaRequired");
    expect(plain.headers.get("set-cookie")).toContain("kb_session=");
  });

  it("wrong answers while managing it are limited (10 per 15 minutes) and a blocked person gets 429 even with the right ones", async () => {
    const ana = await person();
    const { secret } = await enrol(ana);
    const off = (code: string) => call(disableRoute.POST, "/api/auth/mfa/disable", { method: "POST", cookie: ana.cookie, json: { currentPassword: PASSWORD, code } });
    for (let i = 0; i < 10; i++) expect((await off("000000")).status).toBe(400);
    expect((await off(codeNow(secret))).status).toBe(429);
    expect(count("user_mfa", "status = 'enabled'")).toBe(1);
  });
});

describe("who may do what", () => {
  const routes: [string, (cookie?: string) => Promise<Response>][] = [
    ["status", (cookie) => call(mfaStatusRoute.GET, "/api/auth/mfa", { cookie })],
    ["setup", (cookie) => call(setupRoute.POST, "/api/auth/mfa/setup", { method: "POST", cookie, json: { currentPassword: PASSWORD } })],
    ["enable", (cookie) => call(enableRoute.POST, "/api/auth/mfa/enable", { method: "POST", cookie, json: { code: "123456" } })],
    ["new codes", (cookie) => call(recoveryRoute.POST, "/api/auth/mfa/recovery-codes", { method: "POST", cookie, json: { currentPassword: PASSWORD, code: "123456" } })],
    ["turn off", (cookie) => call(disableRoute.POST, "/api/auth/mfa/disable", { method: "POST", cookie, json: { currentPassword: PASSWORD, code: "123456" } })],
  ];

  it.each(routes)("%s needs a session", async (_name, run) => {
    expect((await run(undefined)).status).toBe(401);
  });

  it("is open to every role for their OWN account (a viewer can protect themself), and never touches anyone else's", async () => {
    const viewer = await person("viewer");
    const ana = await person("admin");
    const { secret } = await enrol(viewer);
    expect(count("user_mfa", `user_id = '${viewer.userId}'`)).toBe(1);
    expect(count("user_mfa", `user_id = '${ana.userId}'`)).toBe(0);
    expect(secret).toBeTruthy();
    // There is no way to name another account in any of these requests (the body schema is strict and the account comes from the session).
    const res = await call(setupRoute.POST, "/api/auth/mfa/setup", { method: "POST", cookie: ana.cookie, json: { currentPassword: PASSWORD, userId: viewer.userId } });
    expect(res.status).toBe(400);
  });

  it("is refused while a temporary password is still in use (the password change comes first)", async () => {
    const ana = await person();
    identity.setTemporaryPassword(ana.userId, await hashPassword(PASSWORD, { N: 1024, r: 8, p: 1 }), new Date(Date.now() + 3600_000).toISOString());
    const stale = seedMember(db, orgId, ana.email, "member").cookie;
    const res = await call(setupRoute.POST, "/api/auth/mfa/setup", { method: "POST", cookie: stale, json: { currentPassword: PASSWORD } });
    expect(res.status).toBe(403);
    expect((await body<{ code: string }>(res)).code).toBe("password_change_required");
  });

  it("refuses cross-site requests on every state-changing route", async () => {
    const ana = await person();
    const evil = { origin: "https://evil.example", host: "localhost:3000" };
    for (const [path, handler, json] of [
      ["/api/auth/mfa/setup", setupRoute.POST, { currentPassword: PASSWORD }],
      ["/api/auth/mfa/enable", enableRoute.POST, { code: "123456" }],
      ["/api/auth/mfa/disable", disableRoute.POST, { currentPassword: PASSWORD, code: "123456" }],
      ["/api/auth/mfa/recovery-codes", recoveryRoute.POST, { currentPassword: PASSWORD, code: "123456" }],
    ] as const) {
      expect((await call(handler, path, { method: "POST", cookie: ana.cookie, json, headers: evil })).status, path).toBe(403);
    }
    expect(count("user_mfa")).toBe(0);
  });
});

describe("the Super Admin resets a person who lost their phone and their recovery codes", () => {
  const reset = (cookie: string | undefined, userId: string) => call(platformMfaRoute.DELETE, `/api/platform/users/${userId}/mfa`, { method: "DELETE", cookie, params: { userId } });

  it("removes the second step, signs them out everywhere, audits it, and leaves them able to sign in with their password", async () => {
    const root = await person("owner", { platformAdmin: true });
    const ana = await person();
    const { secret } = await enrol(ana);
    const other = seedMember(db, orgId, ana.email, "member").cookie;
    expect((await me(other)).status).toBe(200);

    const res = await reset(root.cookie, ana.userId);
    expect(res.status).toBe(200);
    expect(await body(res)).toMatchObject({ reset: true, hadTwoStep: true, email: ana.email });
    expect(count("user_mfa")).toBe(0);
    expect(count("mfa_recovery_codes")).toBe(0);
    expect(count("auth_sessions", `user_id = '${ana.userId}'`)).toBe(0);
    expect((await me(other)).status).toBe(401);
    expect(audit("platform.user.mfa_reset")).toEqual([expect.objectContaining({ actor_email: root.email, details: '{"hadTwoStep":true}' })]);
    expect(JSON.stringify(rows("SELECT * FROM audit_log"))).not.toContain(secret);

    const plain = await login(ana.email);
    expect(plain.status).toBe(200);
    expect(await body(plain)).not.toHaveProperty("mfaRequired");
  });

  it("is for Super Admins only: an owner or admin of the workspace, or a member, is refused and nothing changes", async () => {
    const ana = await person();
    await enrol(ana);
    for (const role of ["owner", "admin", "member", "viewer"] as const) {
      const caller = await person(role);
      expect((await reset(caller.cookie, ana.userId)).status, role).toBe(403);
    }
    expect((await reset(undefined, ana.userId)).status).toBe(401);
    expect(count("user_mfa")).toBe(1);
  });

  it("can't be used on oneself or on another Super Admin (the server operator does that), or on a person who doesn't exist", async () => {
    const root = await person("owner", { platformAdmin: true });
    const otherRoot = await person("owner", { platformAdmin: true });
    await enrol(otherRoot);
    expect((await reset(root.cookie, root.userId)).status).toBe(409);
    expect((await reset(root.cookie, otherRoot.userId)).status).toBe(409);
    expect((await reset(root.cookie, "no-such-person")).status).toBe(404);
    expect(count("user_mfa")).toBe(1);
  });

  it("says so honestly when the person had nothing to remove", async () => {
    const root = await person("owner", { platformAdmin: true });
    const ana = await person();
    expect(await body(await reset(root.cookie, ana.userId))).toMatchObject({ reset: true, hadTwoStep: false });
  });
});

describe("the operator's last resort: npm run owner:recover -- --reset-mfa", () => {
  it("removes only the owner account's second step and sessions, writes one audit record, and changes nothing without --apply", async () => {
    // @ts-expect-error the script is plain JavaScript
    const script = (await import("../scripts/owner-recover.mjs")) as { recoverOwner: (db: Database.Database, options: Record<string, unknown>) => { applied: boolean; plan: { steps: { code: string }[] }; before: { twoStep: boolean }; after: { twoStep: boolean } } };
    const root = await person("owner", { platformAdmin: true });
    const ana = await person();
    await enrol(root);
    await enrol(ana);
    const options = { email: root.email, password: PASSWORD, params: { N: 1024, r: 8, p: 1 }, resetMfa: true };

    const dry = script.recoverOwner(db, { ...options, apply: false });
    expect(dry.applied).toBe(false);
    expect(dry.before.twoStep).toBe(true);
    expect(dry.plan.steps.map((s) => s.code)).toEqual(["reset-mfa"]);
    expect(count("user_mfa")).toBe(2);

    const done = script.recoverOwner(db, { ...options, apply: true });
    expect(done.applied).toBe(true);
    expect(done.after.twoStep).toBe(false);
    expect(count("user_mfa", `user_id = '${root.userId}'`)).toBe(0);
    expect(count("user_mfa", `user_id = '${ana.userId}'`)).toBe(1); // nobody else is touched
    expect(count("mfa_recovery_codes", `user_id = '${ana.userId}'`)).toBe(10);
    expect(count("auth_sessions", `user_id = '${root.userId}'`)).toBe(0);
    expect(rows("SELECT details FROM audit_log WHERE action = 'platform.owner.recover'")).toEqual([expect.objectContaining({ details: expect.stringContaining('"mfaReset":true') })]);

    expect(script.recoverOwner(db, { ...options, apply: true }).plan.steps).toEqual([]); // safe to repeat
  });
});

describe("the service on its own", () => {
  it("accepts a code only from a step newer than the last accepted one, even when called twice at the same instant", async () => {
    const ana = await person();
    const service = new MfaService(db, () => new MfaCrypto(KEY_A));
    const { secret } = service.beginSetup({ id: ana.userId, email: ana.email });
    const now = Date.now();
    const code = totpForStep(base32Decode(secret), stepAt(now));
    expect(service.confirmSetup(ana.userId, code, now)).toHaveLength(10);
    expect(service.verify(ana.userId, code, now).ok).toBe(false); // the code that enabled it can't be reused
    const next = totpForStep(base32Decode(secret), stepAt(now) + 1);
    expect(service.verify(ana.userId, next, now).ok).toBe(true);
    expect(service.verify(ana.userId, next, now).ok).toBe(false);
  });

  it("restarting setup replaces a pending secret, and never replaces one that is in force", async () => {
    const ana = await person();
    const service = new MfaService(db, () => new MfaCrypto(KEY_A));
    const first = service.beginSetup({ id: ana.userId, email: ana.email });
    const second = service.beginSetup({ id: ana.userId, email: ana.email });
    expect(second.secret).not.toBe(first.secret);
    expect(service.confirmSetup(ana.userId, totpForStep(base32Decode(first.secret), stepAt(Date.now())))).toBeNull(); // the old key is dead
    expect(service.confirmSetup(ana.userId, totpForStep(base32Decode(second.secret), stepAt(Date.now())))).toHaveLength(10);
    expect(() => service.beginSetup({ id: ana.userId, email: ana.email })).toThrow(/already turned on/);
  });
});
