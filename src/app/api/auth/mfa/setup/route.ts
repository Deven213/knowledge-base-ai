import { NextResponse } from "next/server";
import { z } from "zod";
import { MfaAlreadyEnabledError, getMfaService } from "@/server/auth/mfa";
import { isSharedDemoAccount, mfaUnavailableResponse, noStore, reauthenticate } from "@/server/auth/mfa-management";
import { PASSWORD_MAX_LENGTH } from "@/server/auth/password";
import { internalError, jsonError } from "@/server/http";
import { withTenant } from "@/server/tenant";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({ currentPassword: z.string().max(PASSWORD_MAX_LENGTH) }).strict();

/**
 * Step 1 of turning two-step verification on: a new secret, shown once as text and as the otpauth:// address an authenticator app
 * reads. It is NOT in force until step 2 (/enable) accepts a code made from it, so abandoning the setup changes nothing.
 * The current password is required first, so a borrowed session can't enrol someone else's authenticator.
 */
export const POST = withTenant(null, async (request, tenant) => {
  try {
    const parsed = bodySchema.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) return jsonError(400, "Enter your current password.");
    if (isSharedDemoAccount(tenant)) return jsonError(403, "The shared demo account can't use two-step verification.");
    const refused = await reauthenticate(request, tenant, { currentPassword: parsed.data.currentPassword });
    if (refused) return refused;
    const { secret, otpauthUri } = getMfaService().beginSetup({ id: tenant.userId, email: tenant.userEmail });
    return NextResponse.json({ secret, otpauthUri }, { headers: noStore });
  } catch (err) {
    if (err instanceof MfaAlreadyEnabledError) return jsonError(409, err.message);
    return mfaUnavailableResponse(err) ?? internalError("POST /api/auth/mfa/setup", err);
  }
});
