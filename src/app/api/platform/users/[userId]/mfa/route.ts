import { NextResponse } from "next/server";
import { internalError } from "@/server/http";
import { platformContext, platformErrorResponse, platformService } from "@/server/platform/context";
import { withTenant } from "@/server/tenant";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { userId: string };

/** Removes a person's two-step verification (lost phone and recovery codes) and signs them out everywhere. Super Admin only; recorded in the audit log. */
export const DELETE = withTenant<Params>("platform:admin", async (request, tenant, ctx) => {
  try {
    const { userId } = await ctx.params;
    const result = platformService().resetUserMfa(platformContext(request, tenant), userId);
    return NextResponse.json({ reset: true, ...result }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return platformErrorResponse(err) ?? internalError("DELETE /api/platform/users/[userId]/mfa", err);
  }
});
