import "server-only";
import { randomBytes } from "node:crypto";
import type Database from "better-sqlite3";
import { BRAND } from "@/lib/brand";
import { getDb } from "../db/client";
import { generateRecoveryCode, getMfaCrypto, MfaCrypto, normalizeRecoveryCode } from "./mfa-crypto";
import { hashSessionToken, isWellFormedToken } from "./session-lookup";
import { base32Encode, generateTotpSecret, normalizeTotpInput, otpauthUri, verifyTotp } from "./totp";

// Two-step verification: after the password, a six-digit code from an authenticator app (or, for a lost phone, one of ten
// single-use recovery codes). Everything is opt-in per person: nobody is asked for a code until they turn it on themselves,
// so existing accounts and open sign-ins are untouched. The rules that matter:
//  - a code works once (the newest accepted 30-second step is remembered), and wrong codes are limited per challenge here
//    and per account in the routes;
//  - the step between "password right" and "code right" holds NO session: a challenge only proves the password was right,
//    lives five minutes, is single-use, and is burned after five wrong codes;
//  - the authenticator secret is stored sealed, recovery codes only as keyed hashes (mfa-crypto.ts);
//  - being enabled is decided by the database row alone, never by whether the key is configured: a missing key can make
//    sign-in impossible (and says so) but can never silently turn the second step off.

const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ','now')`;

export const CHALLENGE_MINUTES = 5;
export const CHALLENGE_MAX_ATTEMPTS = 5;
export const RECOVERY_CODE_COUNT = 10;

export class MfaAlreadyEnabledError extends Error {
  constructor() {
    super("Two-step verification is already turned on.");
    this.name = "MfaAlreadyEnabledError";
  }
}

export interface MfaStatus {
  enabled: boolean;
  /** Started (a secret exists) but the first code was never confirmed, so it is not in force. */
  setupPending: boolean;
  recoveryCodesRemaining: number;
}

export type MfaVerification = { ok: true; method: "totp" | "recovery"; recoveryCodesRemaining: number } | { ok: false };

export interface Challenge {
  userId: string;
  orgId: string;
  redirect: string | null;
}

interface MfaRow {
  user_id: string;
  secret_sealed: Buffer;
  status: "pending" | "enabled";
  last_used_step: number;
}

export class MfaService {
  /** `crypto` is resolved only when a secret has to be sealed or opened, so status checks work without the key. */
  constructor(
    private readonly db: Database.Database,
    private readonly crypto: () => MfaCrypto = getMfaCrypto,
  ) {}

  private row(userId: string): MfaRow | undefined {
    return this.db.prepare(`SELECT user_id, secret_sealed, status, last_used_step FROM user_mfa WHERE user_id = ?`).get(userId) as MfaRow | undefined;
  }

  isEnabled(userId: string): boolean {
    return this.row(userId)?.status === "enabled";
  }

  status(userId: string): MfaStatus {
    const row = this.row(userId);
    return { enabled: row?.status === "enabled", setupPending: row?.status === "pending", recoveryCodesRemaining: this.recoveryCodesRemaining(userId) };
  }

  recoveryCodesRemaining(userId: string): number {
    return (this.db.prepare(`SELECT COUNT(*) AS n FROM mfa_recovery_codes WHERE user_id = ? AND used_at IS NULL`).get(userId) as { n: number }).n;
  }

  /** Starts (or restarts) setup: a new secret that is not in force until `confirmSetup` accepts a code made from it. */
  beginSetup(user: { id: string; email: string }): { secret: string; otpauthUri: string } {
    const crypto = this.crypto();
    if (this.isEnabled(user.id)) throw new MfaAlreadyEnabledError();
    const secret = generateTotpSecret();
    this.db
      .prepare(`INSERT INTO user_mfa (user_id, secret_sealed, status) VALUES (?, ?, 'pending')
                ON CONFLICT(user_id) DO UPDATE SET secret_sealed = excluded.secret_sealed, status = 'pending', last_used_step = 0, enabled_at = NULL, created_at = ${NOW}`)
      .run(user.id, crypto.sealSecret(secret, user.id));
    return { secret: base32Encode(secret), otpauthUri: otpauthUri({ secret, account: user.email, issuer: BRAND.name }) };
  }

  /**
   * Turns it on once the person has shown a code from their app. Returns the recovery codes (the ONLY time they exist in
   * readable form), or null when the code was wrong or there is nothing pending.
   */
  confirmSetup(userId: string, code: unknown, nowMs: number = Date.now()): string[] | null {
    const crypto = this.crypto();
    const row = this.row(userId);
    if (!row || row.status !== "pending") return null;
    const step = verifyTotp(crypto.openSecret(row.secret_sealed, userId), code, nowMs, 0);
    if (step === null) return null;
    return this.db.transaction(() => {
      this.db.prepare(`UPDATE user_mfa SET status = 'enabled', enabled_at = ${NOW}, last_used_step = ? WHERE user_id = ? AND status = 'pending'`).run(step, userId);
      return this.replaceRecoveryCodes(userId, crypto);
    })();
  }

  /** Checks what the person typed: an authenticator code, or a recovery code. A code that was already used never works again. */
  verify(userId: string, input: unknown, nowMs: number = Date.now()): MfaVerification {
    const row = this.row(userId);
    if (!row || row.status !== "enabled") return { ok: false };
    const crypto = this.crypto();
    if (normalizeTotpInput(input) !== null) {
      const step = verifyTotp(crypto.openSecret(row.secret_sealed, userId), input, nowMs, row.last_used_step);
      if (step === null) return { ok: false };
      // Only the request that moves the step forward wins; a second use of the same code changes nothing and fails.
      const moved = this.db.prepare(`UPDATE user_mfa SET last_used_step = ? WHERE user_id = ? AND status = 'enabled' AND last_used_step < ?`).run(step, userId, step).changes === 1;
      return moved ? { ok: true, method: "totp", recoveryCodesRemaining: this.recoveryCodesRemaining(userId) } : { ok: false };
    }
    const recovery = normalizeRecoveryCode(input);
    if (!recovery) return { ok: false };
    const used = this.db
      .prepare(`UPDATE mfa_recovery_codes SET used_at = ${NOW} WHERE user_id = ? AND code_hash = ? AND used_at IS NULL`)
      .run(userId, crypto.hashRecoveryCode(recovery)).changes === 1;
    return used ? { ok: true, method: "recovery", recoveryCodesRemaining: this.recoveryCodesRemaining(userId) } : { ok: false };
  }

  /** A fresh set of ten; every earlier code (used or not) stops working. */
  regenerateRecoveryCodes(userId: string): string[] {
    const crypto = this.crypto();
    return this.db.transaction(() => this.replaceRecoveryCodes(userId, crypto))();
  }

  private replaceRecoveryCodes(userId: string, crypto: MfaCrypto): string[] {
    this.db.prepare(`DELETE FROM mfa_recovery_codes WHERE user_id = ?`).run(userId);
    const insert = this.db.prepare(`INSERT INTO mfa_recovery_codes (user_id, code_hash) VALUES (?, ?)`);
    const codes: string[] = [];
    while (codes.length < RECOVERY_CODE_COUNT) {
      const code = generateRecoveryCode();
      const hash = crypto.hashRecoveryCode(normalizeRecoveryCode(code)!);
      if (this.db.prepare(`SELECT 1 FROM mfa_recovery_codes WHERE user_id = ? AND code_hash = ?`).get(userId, hash)) continue;
      insert.run(userId, hash);
      codes.push(code);
    }
    return codes;
  }

  /** Removes two-step verification entirely (the person's own choice, or an administrator's reset). Needs no key. Returns whether anything was removed. */
  remove(userId: string): boolean {
    return this.db.transaction(() => {
      this.db.prepare(`DELETE FROM mfa_recovery_codes WHERE user_id = ?`).run(userId);
      this.db.prepare(`DELETE FROM mfa_challenges WHERE user_id = ?`).run(userId);
      return this.db.prepare(`DELETE FROM user_mfa WHERE user_id = ?`).run(userId).changes > 0;
    })();
  }

  // ── The step between the password and the code ──

  createChallenge(userId: string, orgId: string, redirect: string | null): { token: string; expiresAt: Date } {
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + CHALLENGE_MINUTES * 60_000);
    this.db.prepare(`DELETE FROM mfa_challenges WHERE expires_at <= ${NOW}`).run();
    this.db.prepare(`INSERT INTO mfa_challenges (token_hash, user_id, org_id, redirect, expires_at) VALUES (?, ?, ?, ?, ?)`).run(hashSessionToken(token), userId, orgId, redirect, expiresAt.toISOString());
    return { token, expiresAt };
  }

  /** The pending sign-in behind a token, or null when it is unknown, expired, used up or malformed. */
  challenge(token: unknown): Challenge | null {
    if (typeof token !== "string" || !isWellFormedToken(token)) return null;
    const row = this.db
      .prepare(`SELECT user_id, org_id, redirect FROM mfa_challenges WHERE token_hash = ? AND expires_at > ${NOW} AND attempts < ${CHALLENGE_MAX_ATTEMPTS}`)
      .get(hashSessionToken(token)) as { user_id: string; org_id: string; redirect: string | null } | undefined;
    return row ? { userId: row.user_id, orgId: row.org_id, redirect: row.redirect } : null;
  }

  /** Counts a wrong code against this challenge; true when that was the last one allowed (the challenge is gone). */
  recordFailedAttempt(token: string): boolean {
    const hash = hashSessionToken(token);
    this.db.prepare(`UPDATE mfa_challenges SET attempts = attempts + 1 WHERE token_hash = ?`).run(hash);
    return this.db.prepare(`DELETE FROM mfa_challenges WHERE token_hash = ? AND attempts >= ${CHALLENGE_MAX_ATTEMPTS}`).run(hash).changes > 0;
  }

  deleteChallenge(token: string): void {
    this.db.prepare(`DELETE FROM mfa_challenges WHERE token_hash = ?`).run(hashSessionToken(token));
  }
}

export function getMfaService(): MfaService {
  return new MfaService(getDb());
}
