import "server-only";
import { getConfig } from "../config";

// Limits how often one person, and one workspace as a whole, may call the endpoints that cost money or CPU: AI answers,
// speech, translations, document and sync processing, consultation processing. They are applied by withTenant (tenant.ts), after
// the person is known to be signed in and allowed to do the thing, so an anonymous visitor never reaches this code and a
// limit can't be used to learn anything. Two scopes per profile:
//  - per person: stops one runaway browser tab, script or stolen session from burning the AI budget;
//  - per workspace: stops one customer's people together from starving everyone else of the shared server and the shared AI account.
// Each scope has a short window (bursts) and a long one (sustained use). A request that is refused is NOT counted, so waiting out
// the advertised time always works.
//
// The numbers are far above what a person can do by hand (a question every few seconds), so normal use never notices them.
// RATE_LIMIT_SCALE multiplies all of them. The counters live in this process's memory: right for one server (this app runs on one,
// because the database is a file), and they reset on a restart. Running several servers would need a shared store (see the
// launch assessment); until then each server enforces its own limit, so the effective limit would grow with their number.

export interface RateRule {
  limit: number;
  windowMs: number;
}

export interface RateProfile {
  user: readonly RateRule[];
  org: readonly RateRule[];
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export const RATE_PROFILES = {
  /** Asking a question (retrieval + the AI model). The most expensive call per request. */
  ask: { user: [{ limit: 12, windowMs: MINUTE }, { limit: 200, windowMs: HOUR }], org: [{ limit: 40, windowMs: MINUTE }, { limit: 1000, windowMs: HOUR }] },
  /** Voice input and "Listen" (speech to text and text to speech share one allowance). */
  speech: { user: [{ limit: 20, windowMs: MINUTE }, { limit: 300, windowMs: HOUR }], org: [{ limit: 60, windowMs: MINUTE }, { limit: 1500, windowMs: HOUR }] },
  /** Suggested questions (an AI call, but small). */
  suggestions: { user: [{ limit: 10, windowMs: MINUTE }, { limit: 60, windowMs: HOUR }], org: [{ limit: 30, windowMs: MINUTE }, { limit: 300, windowMs: HOUR }] },
  /** Showing an answer in another language (an AI call). */
  translate: { user: [{ limit: 6, windowMs: MINUTE }, { limit: 60, windowMs: HOUR }], org: [{ limit: 20, windowMs: MINUTE }, { limit: 300, windowMs: HOUR }] },
  /** Adding documents (reading, OCR and embedding take server time and memory). Roomy enough for a bulk import done one file at a time. */
  upload: { user: [{ limit: 20, windowMs: MINUTE }, { limit: 300, windowMs: HOUR }], org: [{ limit: 40, windowMs: MINUTE }, { limit: 600, windowMs: HOUR }] },
  /** Starting a sync of a connected source, or testing a website address (both fetch from other servers and process what they get). */
  sync: { user: [{ limit: 10, windowMs: MINUTE }, { limit: 100, windowMs: HOUR }], org: [{ limit: 20, windowMs: MINUTE }, { limit: 300, windowMs: HOUR }] },
  /** Finishing or retrying a consultation recording (sends audio to the AI service for transcription and the clinical note). */
  consultation: { user: [{ limit: 10, windowMs: MINUTE }, { limit: 100, windowMs: HOUR }], org: [{ limit: 30, windowMs: MINUTE }, { limit: 400, windowMs: HOUR }] },
} as const satisfies Record<string, RateProfile>;

export type RateProfileName = keyof typeof RATE_PROFILES;

export type RateDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

interface Entry {
  key: string;
  rules: readonly RateRule[];
}

export class RateLimiter {
  /** key + window -> the times (ms) of the requests still inside the window, oldest first. */
  private readonly hits = new Map<string, number[]>();

  constructor(private readonly now: () => number = Date.now) {}

  /**
   * Counts one request against every rule of every entry, or, if ANY rule is already full, counts nothing and says how long to wait
   * (until every full rule has room again). `scale` multiplies each limit (rounded, at least 1).
   */
  check(entries: readonly Entry[], scale = 1): RateDecision {
    const now = this.now();
    if (this.hits.size > 20_000) this.sweep(now);
    let wait = 0;
    const touched: number[][] = [];
    for (const { key, rules } of entries) {
      for (const rule of rules) {
        const id = `${key}|${rule.windowMs}`;
        const recent = (this.hits.get(id) ?? []).filter((t) => t > now - rule.windowMs);
        this.hits.set(id, recent);
        const cap = Math.max(1, Math.round(rule.limit * scale));
        // Full: it has room again when the oldest of the last `cap` requests leaves the window.
        if (recent.length >= cap) wait = Math.max(wait, recent[recent.length - cap]! + rule.windowMs - now);
        touched.push(recent);
      }
    }
    if (wait > 0) return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(wait / 1000)) };
    for (const recent of touched) recent.push(now);
    return { allowed: true };
  }

  private sweep(now: number): void {
    const longest = Math.max(...Object.values(RATE_PROFILES).flatMap((p) => [...p.user, ...p.org].map((r) => r.windowMs)));
    for (const [id, times] of this.hits) if (times.length === 0 || times[times.length - 1]! <= now - longest) this.hits.delete(id);
  }

  reset(): void {
    this.hits.clear();
  }
}

const globalForLimiter = globalThis as unknown as { __kbRateLimiter?: RateLimiter };
export const rateLimiter: RateLimiter = (globalForLimiter.__kbRateLimiter ??= new RateLimiter());

/** Counts one request by this person in this workspace against a profile. */
export function hitRateLimit(profile: RateProfileName, who: { userId: string; orgId: string }): RateDecision {
  const config = getConfig();
  if (config.RATE_LIMITS_DISABLED) return { allowed: true };
  const { user, org } = RATE_PROFILES[profile];
  return rateLimiter.check(
    [
      { key: `${profile}:user:${who.userId}`, rules: user },
      { key: `${profile}:org:${who.orgId}`, rules: org },
    ],
    config.RATE_LIMIT_SCALE,
  );
}

/**
 * The one-click demo sign-in is public, and every call starts a session: cap it per client (when the proxy setup lets us tell clients
 * apart) and for everyone together, so it can't be used to flood the sessions table or to reach the AI endpoints in bulk.
 */
export function hitDemoRateLimit(clientIp: string | null): RateDecision {
  const config = getConfig();
  if (config.RATE_LIMITS_DISABLED) return { allowed: true };
  const entries: Entry[] = [{ key: "demo:all", rules: [{ limit: 60, windowMs: MINUTE }] }];
  if (clientIp) entries.push({ key: `demo:ip:${clientIp}`, rules: [{ limit: 10, windowMs: MINUTE }] });
  return rateLimiter.check(entries, config.RATE_LIMIT_SCALE);
}

/** Test hook: forget every counter. */
export function resetRateLimitsForTests(): void {
  rateLimiter.reset();
}
