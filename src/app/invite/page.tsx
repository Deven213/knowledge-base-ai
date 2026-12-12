import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/AuthShell";
import { AcceptInvite } from "@/components/auth/AcceptInvite";
import { BRAND } from "@/lib/brand";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: `Join a workspace · ${BRAND.name}`, robots: { index: false } };

/** Public page for invitation links: the person has no account (or session) yet. The token is validated by the server. */
export default async function InvitePage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const raw = (await searchParams).token;
  const token = (Array.isArray(raw) ? raw[0] : raw) ?? "";

  return (
    <AuthShell>
      <AcceptInvite token={token} />
    </AuthShell>
  );
}
