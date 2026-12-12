import "server-only";
import { NextResponse } from "next/server";
import { getAuth, sessionTokenFromRequest } from "./service";
import { getMfaService } from "./mfa";
import { MfaCryptoError, MfaNotConfiguredError } from "./mfa-crypto";
import { verifyPassword } from "./password";
import { mfaManageThrottle, throttleKeys } from "./throttle";
import { getConfig } from "../config";
import { jsonError } from "../http";
import type { TenantContext } from "../tenant";

// Shared by the signed-in routes that manage two-step verification (turn on, off, new recovery codes).

/** Responses carrying a secret or recovery codes must never be cached anywhere. */
export const noStore = { "Cache-Control": "no-store" } as const;

/** The status code and words for "the server can't do two-step verification right now", or null for any other error. */
export function mfaUnavailableResponse(err: unknown): NextResponse | null {
  if (err instanceof MfaNotConfiguredError) return jsonError(503, err.message);
  if (err instanceof MfaCryptoError) {
    console.error(`[mfa] ${err.message}`);
    return jsonError(503, "Two-step verification is unavailable right now. Please contact your administrator.");
  }
  return null;
}

/** The shared demo account is a public login: nobody may put a second step on it (it would lock the demo out for everyone). */
export function isSharedDemoAccount(tenant: TenantContext): boolean {
  const auth = getAuth();
  return auth.demoEnabled && auth.demoUser()?.id === tenant.userId;
}

/**
 * Makes the person prove who they are again before a sensitive change: their current password and, when asked for, a code
 * (authenticator or recovery). Without this, anyone who walked up to an unlocked computer, or held a stolen session, could add
 * their own authenticator, or remove the owner's. Wrong answers are limited per account and per client. Null means "proved".
 */
export async function reauthenticate(request: Request, tenant: TenantContext, proof: { currentPassword: string; code?: string }): Promise<NextResponse | null> {
  const keys = throttleKeys(request, getConfig().TRUSTED_PROXY_HOPS, tenant.userEmail);
  if (mfaManageThrottle.isBlocked(keys)) return jsonError(429, "Too many attempts. Please wait a few minutes and try again.");
  const user = getAuth().identity.findUserById(tenant.userId);
  if (!user) return jsonError(401, "Sign in to continue.");
  if (!(await verifyPassword(proof.currentPassword, user.password_hash))) {
    mfaManageThrottle.recordFailure(keys);
    return jsonError(400, "The current password is not correct.");
  }
  if (proof.code !== undefined) {
    let result;
    try {
      result = getMfaService().verify(user.id, proof.code);
    } catch (err) {
      const unavailable = mfaUnavailableResponse(err);
      if (unavailable) return unavailable;
      throw err;
    }
    if (!result.ok) {
      mfaManageThrottle.recordFailure(keys);
      return jsonError(400, "That code isn't right. Use a code from your authenticator app, or one of your recovery codes.");
    }
  }
  mfaManageThrottle.clear(keys.filter((k) => k.startsWith("acct:")));
  return null;
}

/** Ends every other sign-in of this account (keeps the one making the request). Used after two-step verification changes. */
export function endOtherSessions(request: Request, userId: string): void {
  getAuth().deleteOtherSessionsOfUser(userId, sessionTokenFromRequest(request));
}
