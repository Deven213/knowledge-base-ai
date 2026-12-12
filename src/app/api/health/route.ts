// public-route: the health check that uptime monitors and the hosting platform's load balancer call. It has no session and says almost nothing.
import { NextResponse } from "next/server";
import { getDb } from "@/server/db/client";
import { MIGRATION_COUNT, schemaVersion } from "@/server/db/migrate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Is this server able to do its job right now? True only when the database opens, answers a query, and is at the schema this
 * version of the app expects (a half-migrated or missing database means every request would fail, so the platform should not
 * send traffic here). The answer is deliberately tiny: "ok" or "unavailable" plus the one check, with no version numbers, paths,
 * counts, configuration or error text, because anyone on the internet may ask. Never cached. Use GET or HEAD.
 */
function databaseIsReady(): boolean {
  try {
    const db = getDb();
    db.prepare("SELECT 1").get();
    return schemaVersion(db) === MIGRATION_COUNT;
  } catch {
    return false;
  }
}

function answer(includeBody: boolean): NextResponse {
  const ready = databaseIsReady();
  const headers = { "Cache-Control": "no-store" };
  const status = ready ? 200 : 503;
  if (!includeBody) return new NextResponse(null, { status, headers });
  return NextResponse.json({ status: ready ? "ok" : "unavailable", checks: { database: ready ? "ok" : "failing" } }, { status, headers });
}

export function GET() {
  return answer(true);
}

export function HEAD() {
  return answer(false);
}
