import { NextResponse } from "next/server";
import { z } from "zod";
import { AuditLog, auditActor, auditIp } from "@/server/audit/audit";
import { getMfaService } from "@/server/auth/mfa";
import { mfaUnavailableResponse, noStore, reauthenticate } from "@/server/auth/mfa-management";
import { PASSWORD_MAX_LENGTH } from "@/server/auth/password";
import { getConfig } from "@/server/config";
import { getDb } from "@/server/db/client";
import { internalError, jsonError } from "@/server/http";
import { withTenant } from "@/server/tenant";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({ currentPassword: z.string().max(PASSWORD_MAX_LENGTH), code: z.string().max(32) }).strict();

/**
 * A new set of ten recovery codes (for when the old ones were lost, shown to someone else, or are running out). Every earlier code,
 * used or not, stops working at once. Needs the current password and a code, and returns the new codes this one time.
 */
export const POST = withTenant(null, async (request, tenant) => {
  try {
    const parsed = bodySchema.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) return jsonError(400, "Enter your current password and a code.");
    if (!getMfaService().isEnabled(tenant.userId)) return jsonError(409, "Two-step verification isn't turned on.");
    const refused = await reauthenticate(request, tenant, parsed.data);
    if (refused) return refused;
    const recoveryCodes = getMfaService().regenerateRecoveryCodes(tenant.userId);
    new AuditLog(getDb()).record({ actor: auditActor(tenant), action: "auth.mfa.recovery_codes.regenerate", ip: auditIp(request, getConfig().TRUSTED_PROXY_HOPS) });
    return NextResponse.json({ recoveryCodes }, { headers: noStore });
  } catch (err) {
    return mfaUnavailableResponse(err) ?? internalError("POST /api/auth/mfa/recovery-codes", err);
  }
});
