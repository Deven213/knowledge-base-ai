import { NextResponse } from "next/server";
import { z } from "zod";
import { AuditLog, auditActor, auditIp } from "@/server/audit/audit";
import { getMfaService } from "@/server/auth/mfa";
import { endOtherSessions, mfaUnavailableResponse, noStore, reauthenticate } from "@/server/auth/mfa-management";
import { PASSWORD_MAX_LENGTH } from "@/server/auth/password";
import { getConfig } from "@/server/config";
import { getDb } from "@/server/db/client";
import { internalError, jsonError } from "@/server/http";
import { withTenant } from "@/server/tenant";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({ currentPassword: z.string().max(PASSWORD_MAX_LENGTH), code: z.string().max(32) }).strict();

/**
 * Turns two-step verification off. Needs the current password AND a valid code (authenticator or recovery): without both, a stolen
 * session could simply remove the protection. The secret and every recovery code are deleted, and every other sign-in ends.
 */
export const POST = withTenant(null, async (request, tenant) => {
  try {
    const parsed = bodySchema.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) return jsonError(400, "Enter your current password and a code.");
    const mfa = getMfaService();
    if (!mfa.isEnabled(tenant.userId)) return jsonError(409, "Two-step verification isn't turned on.");
    const refused = await reauthenticate(request, tenant, parsed.data);
    if (refused) return refused;
    getDb().transaction(() => {
      mfa.remove(tenant.userId);
      new AuditLog(getDb()).record({ actor: auditActor(tenant), action: "auth.mfa.disable", ip: auditIp(request, getConfig().TRUSTED_PROXY_HOPS) });
    })();
    endOtherSessions(request, tenant.userId);
    return NextResponse.json({ enabled: false }, { headers: noStore });
  } catch (err) {
    return mfaUnavailableResponse(err) ?? internalError("POST /api/auth/mfa/disable", err);
  }
});
