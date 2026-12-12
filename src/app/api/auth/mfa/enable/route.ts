import { NextResponse } from "next/server";
import { z } from "zod";
import { AuditLog, auditActor, auditIp } from "@/server/audit/audit";
import { getMfaService } from "@/server/auth/mfa";
import { endOtherSessions, mfaUnavailableResponse, noStore } from "@/server/auth/mfa-management";
import { mfaManageThrottle, throttleKeys } from "@/server/auth/throttle";
import { getConfig } from "@/server/config";
import { getDb } from "@/server/db/client";
import { internalError, jsonError } from "@/server/http";
import { withTenant } from "@/server/tenant";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({ code: z.string().max(32) }).strict();

/**
 * Step 2: the person types the code their app now shows, which proves the secret really is in their app. Only then is two-step
 * verification in force, and the ten recovery codes are created and returned (this one time; only keyed hashes are kept).
 * Every other sign-in of the account ends, so a session someone else may hold doesn't outlive the new protection.
 */
export const POST = withTenant(null, async (request, tenant) => {
  try {
    const parsed = bodySchema.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) return jsonError(400, "Enter the 6-digit code from your authenticator app.");
    const config = getConfig();
    const keys = throttleKeys(request, config.TRUSTED_PROXY_HOPS, tenant.userEmail);
    if (mfaManageThrottle.isBlocked(keys)) return jsonError(429, "Too many attempts. Please wait a few minutes and try again.");

    const db = getDb();
    const recoveryCodes = getMfaService().confirmSetup(tenant.userId, parsed.data.code);
    if (!recoveryCodes) {
      mfaManageThrottle.recordFailure(keys);
      return jsonError(400, "That code isn't right. Check the code in your authenticator app (it changes every 30 seconds) and try again. If setup was never started, start it again.");
    }
    mfaManageThrottle.clear(keys.filter((k) => k.startsWith("acct:")));
    endOtherSessions(request, tenant.userId);
    new AuditLog(db).record({ actor: auditActor(tenant), action: "auth.mfa.enable", ip: auditIp(request, config.TRUSTED_PROXY_HOPS) });
    return NextResponse.json({ enabled: true, recoveryCodes }, { headers: noStore });
  } catch (err) {
    return mfaUnavailableResponse(err) ?? internalError("POST /api/auth/mfa/enable", err);
  }
});
