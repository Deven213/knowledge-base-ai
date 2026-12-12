import "server-only";

// Slows down password guessing. Two keys are used together:
//  - the account (email): works even when we can't tell clients apart;
//  - the client IP, but ONLY when we know how many reverse proxies sit in front of the app
//    (TRUSTED_PROXY_HOPS). X-Forwarded-For can be forged by the client, so with no trusted proxy it is ignored.
// In memory: fine for one server; a shared store is needed once the app runs on several.

export class FailureThrottle {
  /** The most keys remembered at once (about a few MB at most). */
  static readonly MAX_ENTRIES = 20_000;
  private readonly entries = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly maxFailures = 10,
    private readonly windowMs = 15 * 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  isBlocked(keys: string[]): boolean {
    return keys.some((key) => {
      const entry = this.entries.get(key);
      return !!entry && entry.resetAt > this.now() && entry.count >= this.maxFailures;
    });
  }

  recordFailure(keys: string[]): void {
    const now = this.now();
    if (this.entries.size > 5000) this.prune(now); // keep memory bounded
    // A flood of made-up emails must not grow memory without limit even while every entry is still live: drop the oldest first.
    for (const key of this.entries.keys()) {
      if (this.entries.size < FailureThrottle.MAX_ENTRIES) break;
      this.entries.delete(key);
    }
    for (const key of keys) {
      const entry = this.entries.get(key);
      if (!entry || entry.resetAt <= now) this.entries.set(key, { count: 1, resetAt: now + this.windowMs });
      else entry.count += 1;
    }
  }

  clear(keys: string[]): void {
    for (const key of keys) this.entries.delete(key);
  }

  private prune(now: number): void {
    for (const [key, entry] of this.entries) if (entry.resetAt <= now) this.entries.delete(key);
  }
}

/**
 * The client's IP as seen by the outermost trusted proxy, or null when unknown. With N trusted proxies the
 * real client is the Nth entry from the RIGHT of X-Forwarded-For (each proxy appends the address it saw);
 * anything further left was supplied by the client and can't be trusted.
 */
export function clientIp(request: Request, trustedHops: number): string | null {
  if (trustedHops <= 0) return null;
  const parts = (request.headers.get("x-forwarded-for") ?? "").split(",").map((p) => p.trim()).filter(Boolean);
  const index = parts.length - trustedHops;
  return index >= 0 ? parts[index]! : null;
}

export function throttleKeys(request: Request, trustedHops: number, email?: string): string[] {
  const keys: string[] = [];
  if (email) keys.push(`acct:${email.trim().toLowerCase()}`);
  const ip = clientIp(request, trustedHops);
  if (ip) keys.push(`ip:${ip}`);
  return keys;
}

// One throttle for the whole server process, kept across dev hot-reloads.
const globalForThrottle = globalThis as unknown as {
  __kbLoginThrottle?: FailureThrottle;
  __kbPasswordChangeThrottle?: FailureThrottle;
  __kbMfaThrottle?: FailureThrottle;
  __kbMfaManageThrottle?: FailureThrottle;
};
export const loginThrottle: FailureThrottle = (globalForThrottle.__kbLoginThrottle ??= new FailureThrottle());

/** Wrong "current password" attempts when changing a password (per account and per client): 10 in 15 minutes. */
export const passwordChangeThrottle: FailureThrottle = (globalForThrottle.__kbPasswordChangeThrottle ??= new FailureThrottle(10, 15 * 60_000));

/**
 * Wrong two-step codes at sign-in (per account and per client): 5 in 15 minutes, across every sign-in attempt. A six-digit code has few
 * possibilities, so this is stricter than the password limit; five wrong codes also end the one sign-in attempt (mfa.ts).
 */
export const mfaThrottle: FailureThrottle = (globalForThrottle.__kbMfaThrottle ??= new FailureThrottle(5, 15 * 60_000));

/** Wrong password or code while a signed-in person manages their two-step verification (turn on, off, new recovery codes): 10 in 15 minutes. */
export const mfaManageThrottle: FailureThrottle = (globalForThrottle.__kbMfaManageThrottle ??= new FailureThrottle(10, 15 * 60_000));
