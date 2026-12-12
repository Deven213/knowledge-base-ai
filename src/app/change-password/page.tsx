import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/auth/AuthShell";
import { ChangePassword } from "@/components/auth/ChangePassword";
import { LogoutButton } from "@/components/LogoutButton";
import { BRAND } from "@/lib/brand";
import { requireSessionAllowingPasswordChange } from "@/server/auth/service";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: `Choose a new password · ${BRAND.name}`, robots: { index: false } };

/**
 * Where someone with a temporary password is sent (by the login, the proxy, every product layout and the API client).
 * Also reachable by anyone signed in who wants to change their password. It uses its own plain layout: no sidebar,
 * nothing from the product is on this page.
 */
export default async function ChangePasswordPage() {
  const session = await requireSessionAllowingPasswordChange();
  const forced = session.mustChangePassword;

  return (
    <AuthShell
      homeLink={false}
      actions={
        forced ? (
          <LogoutButton compact />
        ) : (
          <Link href="/admin" className="btn btn-ghost whitespace-nowrap">
            <span className="sm:hidden">Back</span>
            <span className="hidden sm:inline">Back to the app</span>
          </Link>
        )
      }
    >
      <ChangePassword forced={forced} email={session.email} />
    </AuthShell>
  );
}
