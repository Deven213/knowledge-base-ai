import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PASSWORD_MAX_LENGTH as SHARED_MAX, PASSWORD_MIN_LENGTH as SHARED_MIN } from "@/lib/password-policy";
import { isCommonPassword } from "@/lib/password-strength.mjs";
import { ensureBootstrap } from "@/server/auth/bootstrap";
import { IdentityRepository } from "@/server/auth/identity";
import { hashPassword, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, passwordProblem } from "@/server/auth/password";
import type { CreatedCustomerDTO, SessionDTO } from "@/lib/types";
import { body, call, FAST_PASSWORDS, seedMember, seedOrganization, type Seeded } from "./harness";
import { memoryDb, testConfig } from "./helpers";

const h = vi.hoisted(() => ({ db: undefined as unknown as Database.Database }));
vi.mock("@/server/db/client", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/server/db/client")>()), getDb: () => h.db }));
vi.mock("@/server/auth/password", async (importOriginal) => (await import("./helpers")).withFastPasswords(await importOriginal<typeof import("@/server/auth/password")>()));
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

import * as acceptRoute from "@/app/api/auth/accept-invite/route";
import * as changePasswordRoute from "@/app/api/auth/change-password/route";
import * as loginRoute from "@/app/api/auth/login/route";
import * as meRoute from "@/app/api/auth/me/route";
import * as orgInvitationsRoute from "@/app/api/org/invitations/route";
import * as platformOrgsRoute from "@/app/api/platform/organizations/route";

let db: Database.Database;
let P: Seeded;
let O: Seeded;
let counter = 0;
const fresh = (prefix: string) => `${prefix}-${++counter}@customer.test`;
const cookieFrom = (res: Response) => (res.headers.get("set-cookie") ?? "").split(";")[0]!;
/** A password of exactly this many characters (never one repeated character, and not a word anybody guesses first). */
const ofLength = (n: number) => "a1b2c3d4e5f6g7h8i9j0".repeat(Math.ceil(n / 20)).slice(0, n);
const userRow = (email: string) =>
  db.prepare("SELECT id, password_hash, must_change_password AS m, password_policy_ok AS ok FROM users WHERE email = ?").get(email) as { id: string; password_hash: string; m: number; ok: number | null };

const login = (email: string, password: string) => call(loginRoute.POST, "/api/auth/login", { method: "POST", json: { email, password } });
const change = (cookie: string, currentPassword: string, newPassword: string) => call(changePasswordRoute.POST, "/api/auth/change-password", { method: "POST", cookie, json: { currentPassword, newPassword } });
const me = async (cookie: string) => call(meRoute.GET, "/api/auth/me", { cookie });

async function firstLogin(name: string) {
  const email = fresh("admin");
  const res = await call(platformOrgsRoute.POST, "/api/platform/organizations", { method: "POST", cookie: P.cookie, json: { name, adminEmail: email } });
  expect(res.status).toBe(201);
  const temporary = (await body<CreatedCustomerDTO>(res)).credentials!.temporaryPassword;
  const signedIn = await login(email, temporary);
  expect(signedIn.status).toBe(200);
  return { email, temporary, cookie: cookieFrom(signedIn) };
}

beforeEach(() => {
  db = memoryDb();
  h.db = db;
  const hq = seedOrganization(db, "Platform HQ");
  P = seedMember(db, hq, "super@platform.test", "owner", { platformAdmin: true });
  O = seedMember(db, seedOrganization(db, "Acme"), "owner@acme.test", "owner");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe("the minimum password length is 12", () => {
  it("is one shared constant, used by the server and by the forms", () => {
    expect(SHARED_MIN).toBe(12);
    expect(PASSWORD_MIN_LENGTH).toBe(SHARED_MIN);
    expect(PASSWORD_MAX_LENGTH).toBe(SHARED_MAX);
  });

  it.each([
    [0, false],
    [4, false], // the old minimum
    [11, false],
    [12, true],
    [13, true],
    [40, true],
    [200, true],
    [201, false],
  ])("a password of %i characters is accepted: %s", (length, accepted) => {
    const problem = passwordProblem(ofLength(length), "someone@example.test");
    expect(problem === null).toBe(accepted);
    if (!accepted && length < 12) expect(problem).toBe("Use at least 12 characters.");
    if (!accepted && length > 200) expect(problem).toBe("Use at most 200 characters.");
  });

  it("still refuses what was refused before: not a string, your own email address, and one repeated character", () => {
    expect(passwordProblem(undefined, "a@b.test")).toBe("Enter a password.");
    expect(passwordProblem("alexander@b.test", "ALEXANDER@b.test")).toMatch(/email/);
    expect(passwordProblem("aaaaaaaaaaaaaaaa", "a@b.test")).toMatch(/repetitive/);
  });
});

describe("what makes a long password still too easy to guess", () => {
  it.each([
    "Password123456", // a famous word with digits added
    "password1234567890",
    "P@ssw0rd2026!!", // the same with the usual letter swaps
    "letmeinletmein", // a short word repeated
    "qwertyuiopas", // a keyboard walk
    "abcdefghijkl",
    "123456789012", // counting
    "9876543210987", // counting down
    "iloveyou2026!!",
    "Welcome-Welcome",
  ])("refuses %s", (password) => {
    expect(isCommonPassword(password), password).toBe(true);
    expect(passwordProblem(password, "someone@example.test"), password).toMatch(/too easy to guess/);
  });

  it.each(["correct horse battery staple", "Tr0ub4dor&3-plum-river", "my dog ate 7 blue plums today", "w7#kR2!pLq9$vZ", "twelve chars", "My own new password 42"])("accepts %s", (password) => {
    expect(isCommonPassword(password), password).toBe(false);
    expect(passwordProblem(password, "someone@example.test"), password).toBeNull();
  });

  it("does no composition tricks: a long phrase of lower-case words is fine, and the rule never mentions the person's email name", () => {
    expect(passwordProblem("quiet river morning lantern", "quiet@example.test")).toBeNull();
  });
});

describe("choosing a password through the real endpoints", () => {
  it("the forced first change refuses 11 characters and a famous password (the temporary password stays valid) and accepts exactly 12", async () => {
    const { email, temporary, cookie } = await firstLogin("Initech");

    const tooShort = await change(cookie, temporary, ofLength(11));
    expect(tooShort.status).toBe(400);
    expect((await body<{ error: string }>(tooShort)).error).toBe("Use at least 12 characters.");
    const famous = await change(cookie, temporary, "Password123456");
    expect(famous.status).toBe(400);
    expect((await body<{ error: string }>(famous)).error).toMatch(/too easy to guess/);
    expect(userRow(email).m).toBe(1); // nothing changed
    expect((await login(email, temporary)).status).toBe(200); // the temporary password still works

    const ok = await change(cookie, temporary, ofLength(12));
    expect(ok.status).toBe(200);
    expect(userRow(email).m).toBe(0);
    // Everything else about the change still happens: the temporary password is dead, the old sign-ins ended, the new one works.
    expect((await login(email, temporary)).status).toBe(401);
    expect((await me(cookie)).status).toBe(401);
    const signedIn = await login(email, ofLength(12));
    expect(signedIn.status).toBe(200);
    expect(await body(signedIn)).toMatchObject({ passwordChangeRequired: false });
    expect(userRow(email).password_hash).toMatch(/^scrypt\$/);
    expect(userRow(email).ok).toBe(1);
    expect((db.prepare("SELECT details FROM audit_log WHERE action = 'auth.password.change'").get() as { details: string }).details).toBe('{"forced":true}');
  });

  it("a person who already has a password can change it to 12 characters; 11 is refused and nothing changes", async () => {
    const { email, temporary, cookie } = await firstLogin("Initech");
    const own = cookieFrom(await change(cookie, temporary, ofLength(14)));

    expect((await change(own, ofLength(14), ofLength(11))).status).toBe(400);
    expect((await login(email, ofLength(14))).status).toBe(200); // unchanged

    expect((await change(own, ofLength(14), "a brand new passphrase")).status).toBe(200);
    expect((await login(email, "a brand new passphrase")).status).toBe(200);
    expect((await login(email, ofLength(14))).status).toBe(401);
  });

  it("joining through an invitation: 11 characters are refused and the invitation is not used up, 12 are accepted", async () => {
    const invited = fresh("newbie");
    const created = await call(orgInvitationsRoute.POST, "/api/org/invitations", { method: "POST", cookie: O.cookie, json: { email: invited, role: "member" } });
    const token = new URL((await body<{ url: string }>(created)).url).searchParams.get("token")!;
    const accept = (password: string) => call(acceptRoute.POST, "/api/auth/accept-invite", { method: "POST", json: { token, password } });

    const tooShort = await accept(ofLength(11));
    expect(tooShort.status).toBe(400);
    expect((await body<{ error: string }>(tooShort)).error).toMatch(/at least 12/);
    expect(db.prepare("SELECT 1 FROM users WHERE email = ?").get(invited)).toBeUndefined();
    expect((await call(acceptRoute.GET, `/api/auth/accept-invite?token=${token}`)).status).toBe(200); // still valid

    expect((await accept(ofLength(12))).status).toBe(200);
    expect((await login(invited, ofLength(12))).status).toBe(200);
  });

  it("the first owner (BOOTSTRAP_OWNER_PASSWORD) follows the same rule", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const owner = { ...testConfig(), BOOTSTRAP_OWNER_EMAIL: "boss@example.test", DEMO_USER_PASSWORD: undefined };
    const tooShort = memoryDb();
    expect((await ensureBootstrap(tooShort, { ...owner, BOOTSTRAP_OWNER_PASSWORD: ofLength(11) }, FAST_PASSWORDS)).owner).toBe("rejected");
    expect(new IdentityRepository(tooShort).findUserByEmail("boss@example.test")).toBeUndefined();

    const ok = memoryDb();
    expect((await ensureBootstrap(ok, { ...owner, BOOTSTRAP_OWNER_PASSWORD: ofLength(12) }, FAST_PASSWORDS)).owner).toBe("created");
    expect(new IdentityRepository(ok).findUserByEmail("boss@example.test")).toBeDefined();
  });
});

describe("accounts that predate the rule keep working (nobody is locked out or signed out by the change)", () => {
  /** An account exactly as it exists today in the database: a 4-character password hashed back when 4 was allowed. */
  async function legacyAccount(password: string) {
    const identity = new IdentityRepository(db);
    const orgId = seedOrganization(db, "Legacy Co");
    const email = fresh("legacy");
    const user = identity.createUser({ email, passwordHash: await hashPassword(password, FAST_PASSWORDS) });
    identity.addMember(orgId, user.id, "owner");
    return { email, userId: user.id, orgId };
  }

  it("a 4-character password still signs in, and the account is not forced to change it", async () => {
    const { email } = await legacyAccount("abcd");
    const res = await login(email, "abcd");
    expect(res.status).toBe(200);
    expect(await body(res)).toMatchObject({ passwordChangeRequired: false });
    expect(userRow(email).m).toBe(0);
  });

  it("an already-open sign-in of such an account keeps working, before and after other people sign in or change passwords", async () => {
    const { email, userId, orgId } = await legacyAccount("abcd");
    const { AuthService } = await import("@/server/auth/service");
    const { token } = new AuthService(db, testConfig(), FAST_PASSWORDS).createSession(userId, orgId);
    const cookie = `kb_session=${token}`;
    expect((await me(cookie)).status).toBe(200);

    const { temporary, cookie: other } = await firstLogin("Initech");
    expect((await change(other, temporary, ofLength(12))).status).toBe(200);

    expect((await me(cookie)).status).toBe(200); // untouched
    expect(userRow(email).password_hash).toMatch(/^scrypt\$/);
  });

  it("is reminded, not blocked: the sign-in records that the password is below today's rule, /me says so, and choosing a strong one clears it", async () => {
    const { email } = await legacyAccount("abcd");
    expect(userRow(email).ok).toBeNull(); // not checked yet

    const signedIn = await login(email, "abcd");
    expect(userRow(email).ok).toBe(0);
    const cookie = cookieFrom(signedIn);
    expect((await body<SessionDTO>(await me(cookie))).passwordUpgradeRecommended).toBe(true);

    const changed = await change(cookie, "abcd", "a much stronger passphrase");
    expect(changed.status).toBe(200);
    expect(userRow(email).ok).toBe(1);
    expect((await body<SessionDTO>(await me(cookieFrom(changed)))).passwordUpgradeRecommended).toBe(false);
  });

  it("a password that meets the rule is never reminded", async () => {
    const { email } = await legacyAccount("a perfectly fine passphrase");
    const cookie = cookieFrom(await login(email, "a perfectly fine passphrase"));
    expect(userRow(email).ok).toBe(1);
    expect((await body<SessionDTO>(await me(cookie))).passwordUpgradeRecommended).toBe(false);
  });

  it("a wrong password learns nothing and records nothing", async () => {
    const { email } = await legacyAccount("abcd");
    expect((await login(email, "abce")).status).toBe(401);
    expect(userRow(email).ok).toBeNull();
  });
});

describe("temporary passwords are unaffected", () => {
  it("are still long random strings (a short password is only ever a person's own choice), and still expire", async () => {
    const res = await call(platformOrgsRoute.POST, "/api/platform/organizations", { method: "POST", cookie: P.cookie, json: { name: "Initech", adminEmail: fresh("admin") } });
    const { credentials } = await body<CreatedCustomerDTO>(res);
    expect(credentials!.temporaryPassword).toMatch(/^[A-Za-z2-9]{4}(-[A-Za-z2-9]{4}){3}$/);
    expect(credentials!.temporaryPassword.length).toBe(19);
    expect(passwordProblem(credentials!.temporaryPassword, "x@y.test")).toBeNull(); // and they meet the rule themselves
    const hours = (new Date(credentials!.expiresAt).getTime() - Date.now()) / 3600_000;
    expect(hours).toBeGreaterThan(71);
    expect(hours).toBeLessThan(73);
  });
});

describe("no other length rule is left in the code", () => {
  const ROOT = process.cwd();
  function walk(dir: string): string[] {
    return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
      const child = `${dir}/${e.name}`;
      return e.isDirectory() ? walk(child) : /\.(ts|tsx)$/.test(child) ? [child] : [];
    });
  }
  const sources = walk("src");
  const read = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8");

  it("the minimum is defined once, and nothing mentions the old 4- or 10-character rules", () => {
    expect(sources.filter((f) => /export const PASSWORD_MIN_LENGTH\s*=/.test(read(f)))).toEqual(["src/lib/password-policy.ts"]);
    for (const file of sources) {
      const code = read(file);
      expect(code, file).not.toMatch(/\b10 characters\b|\bat least 10\b|\bat least 4\b/i);
      expect(code, file).not.toMatch(/minLength=\{\s*(?:4|10)\s*\}/);
    }
    for (const doc of ["README.md", ".env.example"]) expect(read(doc), doc).not.toMatch(/at least (?:4|10) characters|\b10 characters\b/i);
  });

  it("every form that creates or changes a password reads the shared constant instead of a number", () => {
    for (const form of ["src/components/auth/ChangePassword.tsx", "src/components/auth/AcceptInvite.tsx"]) {
      const code = read(form);
      expect(code, form).toMatch(/PASSWORD_MIN_LENGTH/);
      expect(code, form).not.toMatch(/(?:password|next)\.length\s*<\s*\d/);
    }
    expect(read("src/server/auth/password.ts")).toMatch(/password\.length < PASSWORD_MIN_LENGTH/);
  });

  it("signing in is never checked against the rule (only choosing a password is), so an older password can't lock anyone out", () => {
    const service = read("src/server/auth/service.ts");
    const authenticate = service.slice(service.indexOf("async authenticate("), service.indexOf("temporaryPasswordExpired"));
    expect(authenticate).not.toMatch(/passwordProblem|PASSWORD_MIN_LENGTH/);
  });
});
