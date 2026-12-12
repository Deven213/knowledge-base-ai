// public-route: the second step of signing in. Nobody has a session yet; the single-use challenge from the password step is what is being redeemed.
import { NextResponse } from "next/server";
import { z } from "zod";
import { AuditLog, auditIp } from "@/server/audit/audit";
import { getMfaService } from "@/server/auth/mfa";
import { MfaCryptoError, MfaNotConfiguredError } from "@/server/auth/mfa-crypto";
import { getAuth } from "@/server/auth/service";
import { completeSignIn } from "@/server/auth/sign-in";
import { mfaThrottle, throttleKeys } from "@/server/auth/throttle";
import { getConfig } from "@/server/config";
import { getDb } from "@/server/db/client";
import { internalError, jsonError, rejectCrossSite } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({ challenge: z.string().max(100), code: z.string().max(64) }).strict();

const EXPIRED = "This sign-in took too long or was already used. Enter your email and password again.";

/**
 * Finishes a sign-in for an account that has two-step verification: the challenge from the password step plus a code from the
 * authenticator app, or one recovery code. Wrong codes are limited three ways: five per challenge (then it is gone), five per
 * account and per client across all attempts, and the code itself works only once. The session is created only here, after the
 * code was right; a recovery code that was used sends the person to the security page to see how many are left.
 */
export async function POST(request: Request) {
  const crossSite = rejectCrossSite(request);
  if (crossSite) return crossSite;
  try {
    const parsed = bodySchema.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) return jsonError(400, "Enter the code from your authenticator app.");
    const { challenge: token, code } = parsed.data;

    const mfa = getMfaService();
    const challenge = mfa.challenge(token);
    if (!challenge) return NextResponse.json({ error: EXPIRED, code: "mfa_challenge_expired" }, { status: 401 });

    const auth = getAuth();
    const user = auth.identity.findUserById(challenge.userId);
    if (!user || user.status !== "active") {
      mfa.deleteChallenge(token);
      return NextResponse.json({ error: EXPIRED, code: "mfa_challenge_expired" }, { status: 401 });
    }

    // The person must still belong to an active workspace (suspended or removed since the password step): the challenge is void then.
    if (!auth.identity.getMembership(challenge.orgId, user.id) || auth.identity.getOrganization(challenge.orgId)?.status !== "active") {
      mfa.deleteChallenge(token);
      return NextResponse.json({ error: EXPIRED, code: "mfa_challenge_expired" }, { status: 401 });
    }

    const config = getConfig();
    const keys = throttleKeys(request, config.TRUSTED_PROXY_HOPS, user.email);
    if (mfaThrottle.isBlocked(keys)) return jsonError(429, "Too many wrong codes. Please wait a few minutes and try again.");

    let result;
    try {
      result = mfa.verify(user.id, code);
    } catch (err) {
      if (err instanceof MfaNotConfiguredError || err instanceof MfaCryptoError) {
        console.error(`[mfa] sign-in blocked: ${err.message}`);
        return jsonError(503, "Two-step verification is unavailable right now. Please contact your administrator.");
      }
      throw err;
    }

    if (!result.ok) {
      mfaThrottle.recordFailure(keys);
      const gone = mfa.recordFailedAttempt(token);
      new AuditLog(getDb()).record({ actor: { userId: user.id, email: user.email, orgId: challenge.orgId }, action: "auth.mfa.verify_failed", outcome: "denied", ip: auditIp(request, config.TRUSTED_PROXY_HOPS) });
      if (gone) return NextResponse.json({ error: "Too many wrong codes. Enter your email and password again.", code: "mfa_challenge_expired" }, { status: 401 });
      return NextResponse.json({ error: "That code isn't right. Check the code in your authenticator app and try again.", code: "mfa_invalid_code" }, { status: 401 });
    }

    mfa.deleteChallenge(token);
    mfaThrottle.clear(keys.filter((k) => k.startsWith("acct:")));
    if (result.method === "recovery") {
      new AuditLog(getDb()).record({
        actor: { userId: user.id, email: user.email, orgId: challenge.orgId },
        action: "auth.mfa.recovery_code.use",
        ip: auditIp(request, config.TRUSTED_PROXY_HOPS),
        details: { remaining: result.recoveryCodesRemaining },
      });
    }
    return completeSignIn(request, user, challenge.orgId, result.method === "recovery" ? "/settings/security" : (challenge.redirect ?? undefined), {
      usedRecoveryCode: result.method === "recovery",
      recoveryCodesRemaining: result.recoveryCodesRemaining,
    });
  } catch (err) {
    return internalError("POST /api/auth/mfa/verify", err);
  }
}
