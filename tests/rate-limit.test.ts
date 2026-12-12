import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetConfigForTests } from "@/server/config";
import { hitDemoRateLimit, hitRateLimit, RATE_PROFILES, RateLimiter, resetRateLimitsForTests, type RateProfileName } from "@/server/security/rate-limit";
import { body, call, seedMember, seedOrganization } from "./harness";
import { memoryDb } from "./helpers";

const h = vi.hoisted(() => ({ db: undefined as unknown as Database.Database }));
vi.mock("@/server/db/client", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/server/db/client")>()), getDb: () => h.db }));

import { withTenant } from "@/server/tenant";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

describe("RateLimiter (the sliding window)", () => {
  let now = 1_000_000;
  const limiter = () => new RateLimiter(() => now);
  const one = (key: string, limit: number, windowMs = MINUTE) => [{ key, rules: [{ limit, windowMs }] }];
  beforeEach(() => {
    now = 1_000_000;
  });

  it("allows exactly `limit` requests in the window, then refuses with the time to wait", () => {
    const l = limiter();
    for (let i = 0; i < 3; i++) {
      expect(l.check(one("k", 3)).allowed).toBe(true);
      now += 1000;
    }
    const refused = l.check(one("k", 3));
    expect(refused).toEqual({ allowed: false, retryAfterSeconds: 57 }); // the first of the three was 3 s ago; it leaves the window in 57 s
  });

  it("slides: room comes back as the oldest requests leave the window, and waiting the advertised time always works", () => {
    const l = limiter();
    for (let i = 0; i < 3; i++) {
      l.check(one("k", 3));
      now += 10_000;
    }
    const first = l.check(one("k", 3));
    expect(first.allowed).toBe(false);
    now += (first as { retryAfterSeconds: number }).retryAfterSeconds * 1000;
    expect(l.check(one("k", 3)).allowed).toBe(true);
    expect(l.check(one("k", 3)).allowed).toBe(false); // only one slot came free
  });

  it("does not count a refused request (hammering a full limit never extends the wait)", () => {
    const l = limiter();
    l.check(one("k", 1));
    const first = l.check(one("k", 1)) as { retryAfterSeconds: number };
    for (let i = 0; i < 500; i++) l.check(one("k", 1));
    expect((l.check(one("k", 1)) as { retryAfterSeconds: number }).retryAfterSeconds).toBe(first.retryAfterSeconds);
    now += MINUTE;
    expect(l.check(one("k", 1)).allowed).toBe(true);
  });

  it("keeps different keys apart", () => {
    const l = limiter();
    expect(l.check(one("a", 1)).allowed).toBe(true);
    expect(l.check(one("a", 1)).allowed).toBe(false);
    expect(l.check(one("b", 1)).allowed).toBe(true);
  });

  it("every rule must have room, and a refusal by one rule counts against none of them", () => {
    const l = limiter();
    const both = [
      { key: "user", rules: [{ limit: 5, windowMs: MINUTE }] },
      { key: "org", rules: [{ limit: 2, windowMs: MINUTE }] },
    ];
    expect(l.check(both).allowed).toBe(true);
    expect(l.check(both).allowed).toBe(true);
    expect(l.check(both).allowed).toBe(false); // the workspace is full
    // The person was NOT charged for the refused one: with the workspace out of the picture they still have 3 of their 5.
    for (let i = 0; i < 3; i++) expect(l.check(one("user", 5)).allowed, String(i)).toBe(true);
    expect(l.check(one("user", 5)).allowed).toBe(false);
  });

  it("a short and a long window together: a burst is stopped by the short one, a steady stream by the long one", () => {
    const l = limiter();
    const rules = [{ key: "k", rules: [{ limit: 3, windowMs: MINUTE }, { limit: 5, windowMs: HOUR }] }];
    for (let i = 0; i < 3; i++) expect(l.check(rules).allowed).toBe(true);
    expect(l.check(rules).allowed).toBe(false);
    now += MINUTE + 1;
    expect(l.check(rules).allowed).toBe(true);
    expect(l.check(rules).allowed).toBe(true); // 5 in the hour now
    now += MINUTE + 1;
    const long = l.check(rules);
    expect(long.allowed).toBe(false);
    expect((long as { retryAfterSeconds: number }).retryAfterSeconds).toBeGreaterThan(3000); // waits for the HOUR window, not the minute
  });

  it("`scale` multiplies the limits (never below one request)", () => {
    const l = limiter();
    for (let i = 0; i < 6; i++) expect(l.check(one("k", 3), 2).allowed).toBe(true);
    expect(l.check(one("k", 3), 2).allowed).toBe(false);
    const half = limiter();
    expect(half.check(one("k", 1), 0.1).allowed).toBe(true); // rounds to 0, held at 1
    expect(half.check(one("k", 1), 0.1).allowed).toBe(false);
  });

  it("forgets old counters, so the memory it uses stays bounded", () => {
    const l = limiter();
    for (let i = 0; i < 20_500; i++) l.check(one(`k${i}`, 1));
    now += 2 * HOUR;
    l.check(one("fresh", 1)); // triggers the sweep
    expect(l["hits"].size).toBeLessThan(5);
  });

  it("the demo sign-in limit (per address and overall) holds, and an unknown address is limited only overall", () => {
    resetRateLimitsForTests();
    for (let i = 0; i < 10; i++) expect(hitDemoRateLimit("203.0.113.9").allowed, String(i)).toBe(true);
    expect(hitDemoRateLimit("203.0.113.9").allowed).toBe(false);
    expect(hitDemoRateLimit("203.0.113.10").allowed).toBe(true); // someone else
    resetRateLimitsForTests();
    for (let i = 0; i < 60; i++) expect(hitDemoRateLimit(null).allowed, String(i)).toBe(true);
    expect(hitDemoRateLimit(null).allowed).toBe(false);
  });
});

describe("the profiles", () => {
  const names = Object.keys(RATE_PROFILES) as RateProfileName[];

  it("cover every kind of expensive call, each with a short and a long window for the person and the workspace", () => {
    expect(names.sort()).toEqual(["ask", "consultation", "speech", "suggestions", "sync", "translate", "upload"]);
    for (const name of names) {
      for (const scope of ["user", "org"] as const) {
        const rules = RATE_PROFILES[name][scope];
        expect(rules.map((r) => r.windowMs), `${name}.${scope}`).toEqual([MINUTE, HOUR]);
        expect(rules[1]!.limit, `${name}.${scope}`).toBeGreaterThan(rules[0]!.limit);
      }
    }
  });

  it("a workspace is allowed more than one person, and the numbers stay in a sensible range (not zero, not unlimited)", () => {
    for (const name of names) {
      const { user, org } = RATE_PROFILES[name];
      for (const i of [0, 1]) {
        expect(org[i]!.limit, name).toBeGreaterThan(user[i]!.limit);
        expect(user[i]!.limit, name).toBeGreaterThanOrEqual(5);
        expect(org[i]!.limit, name).toBeLessThanOrEqual(2000);
      }
    }
    // Answering is the costliest call and has the tightest per-person limit of the AI calls.
    expect(RATE_PROFILES.ask.user[0]!.limit).toBe(12);
  });
});

describe("hitRateLimit and the settings", () => {
  const who = { userId: "u1", orgId: "o1" };
  beforeEach(() => resetRateLimitsForTests());
  afterEach(() => {
    delete process.env.RATE_LIMIT_SCALE;
    delete process.env.RATE_LIMITS_DISABLED;
    resetConfigForTests();
    resetRateLimitsForTests();
  });

  it("limits a person by their own count and the workspace by everyone's", () => {
    for (let i = 0; i < 12; i++) expect(hitRateLimit("ask", who).allowed).toBe(true);
    expect(hitRateLimit("ask", who).allowed).toBe(false);
    // Others in the same workspace are fine until the workspace total (40 a minute) is reached: 12 used, 28 left.
    let allowed = 0;
    for (let n = 0; n < 5; n++) for (let i = 0; i < 12; i++) if (hitRateLimit("ask", { userId: `p${n}`, orgId: "o1" }).allowed) allowed++;
    expect(allowed).toBe(28);
    expect(hitRateLimit("ask", { userId: "other", orgId: "o2" }).allowed).toBe(true); // another workspace is unaffected
  });

  it("each profile counts on its own (asking a lot doesn't use up uploads)", () => {
    for (let i = 0; i < 13; i++) hitRateLimit("ask", who);
    expect(hitRateLimit("upload", who).allowed).toBe(true);
  });

  it("RATE_LIMIT_SCALE changes every limit", () => {
    process.env.RATE_LIMIT_SCALE = "0.5";
    resetConfigForTests();
    for (let i = 0; i < 6; i++) expect(hitRateLimit("ask", who).allowed).toBe(true);
    expect(hitRateLimit("ask", who).allowed).toBe(false);
  });

  it("RATE_LIMITS_DISABLED=true is the emergency switch: nothing is limited or counted", () => {
    process.env.RATE_LIMITS_DISABLED = "true";
    resetConfigForTests();
    for (let i = 0; i < 500; i++) expect(hitRateLimit("ask", who).allowed).toBe(true);
    expect(hitDemoRateLimit("203.0.113.9").allowed).toBe(true);
    delete process.env.RATE_LIMITS_DISABLED;
    resetConfigForTests();
    expect(hitRateLimit("ask", who).allowed).toBe(true); // and nothing was counted while it was off
  });
});

describe("applied by withTenant: after sign-in and permission, before the work", () => {
  let db: Database.Database;
  let orgId: string;
  const handled = vi.fn();
  const route = withTenant("documents:write", async () => {
    handled();
    return NextResponse.json({ ok: true });
  }, { rateLimit: "translate" }); // 6 a minute per person, 20 per workspace
  const hit = (cookie?: string, headers?: Record<string, string>) => call(route, "/x", { method: "POST", cookie, json: {}, headers });
  let counter = 0;
  const member = (role: "owner" | "admin" | "member" | "viewer" = "admin") => seedMember(db, orgId, `p${++counter}@acme.test`, role);

  beforeEach(() => {
    db = memoryDb();
    h.db = db;
    orgId = seedOrganization(db, "Acme");
    resetRateLimitsForTests();
    handled.mockClear();
  });

  it("answers 429 with Retry-After once a person is over their limit, and the handler is never reached for that request", async () => {
    const ana = member();
    for (let i = 0; i < 6; i++) expect((await hit(ana.cookie)).status, String(i)).toBe(200);
    const res = await hit(ana.cookie);
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
    expect(Number(res.headers.get("retry-after"))).toBeLessThanOrEqual(60);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const payload = await body<{ code: string; error: string; retryAfterSeconds: number }>(res);
    expect(payload.code).toBe("rate_limited");
    expect(payload.retryAfterSeconds).toBe(Number(res.headers.get("retry-after")));
    expect(payload.error).toMatch(/too quickly/);
    expect(handled).toHaveBeenCalledTimes(6);
  });

  it("limits the person, not the workspace: a colleague carries on", async () => {
    const ana = member();
    const bob = member();
    for (let i = 0; i < 7; i++) await hit(ana.cookie);
    expect((await hit(ana.cookie)).status).toBe(429);
    expect((await hit(bob.cookie)).status).toBe(200);
  });

  it("limits the workspace as a whole: enough people together reach it, another workspace never does", async () => {
    const results: number[] = [];
    for (let i = 0; i < 4; i++) {
      const person = member();
      for (let n = 0; n < 6; n++) results.push((await hit(person.cookie)).status);
    }
    expect(results.filter((s) => s === 200)).toHaveLength(20); // the workspace's 20 a minute
    expect(results.filter((s) => s === 429)).toHaveLength(4);
    const elsewhere = seedMember(db, seedOrganization(db, "Other Co"), "x@other.test", "admin");
    expect((await hit(elsewhere.cookie)).status).toBe(200);
  });

  it("only ever applies to people who may use the endpoint: no session is 401, a role without the permission is 403, and neither is counted", async () => {
    expect((await hit(undefined)).status).toBe(401);
    const viewer = member("viewer");
    for (let i = 0; i < 20; i++) expect((await hit(viewer.cookie)).status).toBe(403);
    // The refusals did not use up anyone's allowance (or the workspace's).
    const ana = member();
    for (let i = 0; i < 6; i++) expect((await hit(ana.cookie)).status).toBe(200);
    expect(handled).toHaveBeenCalledTimes(6);
  });

  it("a cross-site request is refused before it can use up the allowance", async () => {
    const ana = member();
    for (let i = 0; i < 20; i++) expect((await hit(ana.cookie, { origin: "https://evil.example", host: "localhost:3000" })).status).toBe(403);
    for (let i = 0; i < 6; i++) expect((await hit(ana.cookie)).status).toBe(200);
  });

  it("someone who must still change a temporary password gets that answer, not a rate-limit one", async () => {
    const ana = member();
    db.prepare("UPDATE users SET must_change_password = 1, temp_password_expires_at = '2999-01-01T00:00:00.000Z' WHERE id = ?").run(ana.userId);
    for (let i = 0; i < 10; i++) {
      const res = await hit(ana.cookie);
      expect(res.status).toBe(403);
      expect((await body<{ code: string }>(res)).code).toBe("password_change_required");
    }
  });

  it("a route without a rateLimit option is not limited at all", async () => {
    const free = withTenant("documents:write", async () => NextResponse.json({ ok: true }));
    const ana = member();
    for (let i = 0; i < 100; i++) expect((await call(free, "/x", { method: "POST", cookie: ana.cookie, json: {} })).status).toBe(200);
  });
});

describe("every endpoint that costs money or CPU is limited", () => {
  const ROOT = process.cwd();
  const read = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8");
  /** The endpoints that reach an AI provider, the speech services, OCR/embedding, a remote source, or start consultation processing. */
  const EXPECTED: Record<string, { method: string; profile: RateProfileName }> = {
    "src/app/api/ask/route.ts": { method: "POST", profile: "ask" },
    "src/app/api/stt/route.ts": { method: "POST", profile: "speech" },
    "src/app/api/tts/route.ts": { method: "POST", profile: "speech" },
    "src/app/api/suggestions/route.ts": { method: "GET", profile: "suggestions" },
    "src/app/api/messages/[id]/language/route.ts": { method: "POST", profile: "translate" },
    "src/app/api/documents/route.ts": { method: "POST", profile: "upload" },
    "src/app/api/integrations/[id]/sync/route.ts": { method: "POST", profile: "sync" },
    "src/app/api/integrations/website/test/route.ts": { method: "POST", profile: "sync" },
    "src/app/api/consultations/[id]/recording/complete/route.ts": { method: "POST", profile: "consultation" },
    "src/app/api/consultations/[id]/retry/route.ts": { method: "POST", profile: "consultation" },
  };

  it.each(Object.entries(EXPECTED))("%s declares its profile", (file, { method, profile }) => {
    const source = read(file);
    const handler = source.indexOf(`export const ${method} = withTenant`);
    expect(handler, `${file} exports ${method} through withTenant`).toBeGreaterThanOrEqual(0);
    const rest = source.slice(handler);
    const next = rest.slice(1).search(/\nexport const [A-Z]+ = /);
    const block = next < 0 ? rest : rest.slice(0, next + 1);
    expect(block, file).toContain(`{ rateLimit: "${profile}" }`);
  });

  it("no other route declares a limit by accident, and the declared profiles are all real", () => {
    const routes = (function walk(dir: string): string[] {
      return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : e.name === "route.ts" ? [`${dir}/${e.name}`] : []));
    })("src/app/api");
    const declared = routes.filter((f) => /rateLimit:/.test(read(f))).sort();
    expect(declared).toEqual(Object.keys(EXPECTED).sort());
    for (const file of declared) for (const [, profile] of read(file).matchAll(/rateLimit:\s*"([a-z]+)"/g)) expect(Object.keys(RATE_PROFILES), file).toContain(profile);
  });

  it("the check is made after the permission check and before the handler runs", () => {
    const source = read("src/server/tenant.ts");
    const permission = source.indexOf("if (action && !can(tenant, action))");
    const limit = source.indexOf("hitRateLimit(options.rateLimit, tenant)");
    const handler = source.indexOf("return handler(request, tenant, ctx)");
    expect(permission).toBeGreaterThan(0);
    expect(limit).toBeGreaterThan(permission);
    expect(handler).toBeGreaterThan(limit);
  });

  it("the public demo sign-in is limited too", () => {
    expect(read("src/app/api/auth/demo/route.ts")).toMatch(/hitDemoRateLimit\(/);
  });
});
