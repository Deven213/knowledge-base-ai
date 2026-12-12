// public-route: this is how people sign in, so it can't require a session.
import { NextResponse } from "next/server";
import { z } from "zod";
import { safeRedirect } from "@/lib/auth-routes";
import { getMfaService } from "@/server/auth/mfa";
import { passwordProblem } from "@/server/auth/password";
import { getAuth } from "@/server/auth/service";
import { completeSignIn } from "@/server/auth/sign-in";
import { loginThrottle, throttleKeys } from "@/server/auth/throttle";
import { getConfig } from "@/server/config";
import { internalError, jsonError, rejectCrossSite } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  email: z.string().max(320),
  password: z.string().max(200),
  redirect: z.string().max(500).optional(),
});

const INVALID = "Invalid email or password.";

/**
 * Email + password sign-in against the users table. The same message for every failure (wrong password,
 * unknown email, disabled account, no workspace): nothing reveals which part was wrong or whether an email
 * is registered. Failed attempts are limited per account, and per client IP when the proxy setup is known.
 */
export async function POST(request: Request) {
  const crossSite = rejectCrossSite(request);
  if (crossSite) return crossSite;
  try {
    const config = getConfig();
    const parsed = bodySchema.safeParse(await request.json().catch(() => undefined));
    const keys = throttleKeys(request, config.TRUSTED_PROXY_HOPS, parsed.success ? parsed.data.email : undefined);
    if (loginThrottle.isBlocked(keys)) return jsonError(429, "Too many sign-in attempts. Please wait a few minutes and try again.");

    const auth = getAuth();
    const user = parsed.success ? await auth.authenticate(parsed.data.email, parsed.data.password) : await auth.authenticate(undefined, undefined);
    // The password was right, so saying why is safe: a temporary password that has run out (or was revoked).
    if (user && auth.temporaryPasswordExpired(user)) {
      return NextResponse.json({ error: "Your temporary password has expired. Ask your administrator for new credentials.", code: "temporary_password_expired" }, { status: 403 });
    }
    const org = user ? auth.defaultOrganization(user.id) : undefined;
    // The password was right, so saying why is safe: the person's workspace has been suspended.
    if (user && !org && auth.onlySuspendedWorkspaces(user.id)) {
      return NextResponse.json({ error: "Your workspace is suspended. Please contact your administrator.", code: "workspace_suspended" }, { status: 403 });
    }
    // Same reasoning: the password was right, and an account that no workspace contains would otherwise look exactly like a
    // wrong password (this is what the owner address added to .env after the first owner existed ran into).
    if (user && !org && auth.belongsToNoWorkspace(user.id)) {
      return NextResponse.json({ error: "Your account doesn't belong to any workspace yet. Ask your administrator to add you to one.", code: "no_workspace" }, { status: 403 });
    }
    if (!user || !org) {
      loginThrottle.recordFailure(keys);
      return jsonError(401, INVALID);
    }
    // Only the account's counter is reset: signing in to your own account must not wipe the IP's failure count.
    loginThrottle.clear(keys.filter((k) => k.startsWith("acct:")));

    // The password was right, so this is the moment (the only one) the plain password is at hand to see whether it meets today's
    // rule. Accounts from before the rule keep working; they are only reminded, inside the product, to choose a stronger one.
    if (parsed.success) auth.identity.setPasswordPolicyOk(user.id, passwordProblem(parsed.data.password, user.email) === null);

    const redirect = parsed.success ? parsed.data.redirect : undefined;
    // Two-step verification is on for this account: no session yet. The browser gets a short-lived, single-use challenge and must
    // come back with a code (POST /api/auth/mfa/verify). Whether it is on is decided by the database row alone.
    const mfa = getMfaService();
    if (mfa.isEnabled(user.id)) {
      const { token, expiresAt } = mfa.createChallenge(user.id, org.orgId, safeRedirect(redirect));
      return NextResponse.json({ mfaRequired: true, challenge: token, expiresAt: expiresAt.toISOString() }, { headers: { "Cache-Control": "no-store" } });
    }
    return completeSignIn(request, user, org.orgId, redirect);
  } catch (err) {
    return internalError("POST /api/auth/login", err);
  }
}
