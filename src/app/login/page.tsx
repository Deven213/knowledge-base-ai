import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AuthHeading, AuthShell } from "@/components/auth/AuthShell";
import { LoginForm } from "@/components/auth/LoginForm";
import { safeRedirect } from "@/lib/auth-routes";
import { BRAND } from "@/lib/brand";
import { currentSession } from "@/server/auth/service";
import { demoCredentialsToShow } from "@/server/auth/demo";
import { getConfig } from "@/server/config";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: `Sign in · ${BRAND.name}` };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ redirect?: string | string[] }> }) {
  const raw = (await searchParams).redirect;
  const target = safeRedirect(Array.isArray(raw) ? raw[0] : raw);
  if (await currentSession()) redirect(target); // already signed in

  // Null unless a demo account was deliberately set up AND the deployment asked to show it (no built-in password, nothing in the source).
  const demo = demoCredentialsToShow(getConfig());

  return (
    <AuthShell
      actions={
        <Link href="/" className="btn btn-ghost whitespace-nowrap" aria-label="Back to home">
          <ArrowLeft className="h-4 w-4" aria-hidden /> <span className="hidden sm:inline">Back to home</span>
        </Link>
      }
    >
      <AuthHeading title="Welcome back">Sign in to your {BRAND.category}</AuthHeading>
      <LoginForm redirect={target} emailPlaceholder="you@company.com" demo={demo} />
      <p className="mt-6 border-t border-slate-100 pt-4 text-center text-xs text-slate-500">
        First time here? Sign in with the temporary password you were given. You will be asked to choose your own password before you continue.
      </p>
    </AuthShell>
  );
}
