import { NextResponse } from "next/server";
import { getMfaService } from "@/server/auth/mfa";
import { isSharedDemoAccount, noStore } from "@/server/auth/mfa-management";
import { getConfig } from "@/server/config";
import { internalError } from "@/server/http";
import { withTenant } from "@/server/tenant";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Where this person stands with two-step verification, and whether this server can offer it (MFA_ENCRYPTION_KEY set; not the shared demo account). */
export const GET = withTenant(null, (_request, tenant) => {
  try {
    return NextResponse.json(
      { ...getMfaService().status(tenant.userId), available: !!getConfig().MFA_ENCRYPTION_KEY && !isSharedDemoAccount(tenant) },
      { headers: noStore },
    );
  } catch (err) {
    return internalError("GET /api/auth/mfa", err);
  }
});
