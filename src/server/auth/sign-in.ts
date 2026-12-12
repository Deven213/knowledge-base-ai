import "server-only";
import { NextResponse } from "next/server";
import { PASSWORD_CHANGE_PATH, safeRedirect } from "@/lib/auth-routes";
import { AuditLog, auditIp } from "../audit/audit";
import { getConfig } from "../config";
import { getDb } from "../db/client";
import type { UserRow } from "./identity";
import { getAuth, sessionCookie } from "./service";

/**
 * The last step of EVERY sign-in, whether the password was enough or a two-step code followed it: the platform administrator's
 * sign-in is recorded (before the session exists: no record, no session), the session starts, and the cookie is set.
 * The response is never cached. Throws (like createSession) if the person may not sign in to that workspace any more.
 */
export function completeSignIn(request: Request, user: UserRow, orgId: string, redirect: string | undefined, extra: Record<string, unknown> = {}): NextResponse {
  const config = getConfig();
  const auth = getAuth();
  if (user.is_platform_admin === 1) {
    new AuditLog(getDb()).record({
      actor: { userId: user.id, email: user.email, orgId },
      action: "auth.platform_admin.login",
      ip: auditIp(request, config.TRUSTED_PROXY_HOPS),
    });
  }
  auth.identity.touchLogin(user.id);
  const { token, expiresAt } = auth.createSession(user.id, orgId);
  // With a temporary password the only place to go is the page where a new one is chosen.
  const mustChange = user.must_change_password === 1;
  const res = NextResponse.json({ redirect: mustChange ? PASSWORD_CHANGE_PATH : safeRedirect(redirect), passwordChangeRequired: mustChange, ...extra }, { headers: { "Cache-Control": "no-store" } });
  res.cookies.set(sessionCookie(token, expiresAt, request));
  return res;
}
