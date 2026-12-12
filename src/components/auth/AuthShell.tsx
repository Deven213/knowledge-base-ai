import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/Logo";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { BRAND } from "@/lib/brand";

/**
 * The frame of every screen that is outside the app shell and has no session behind it yet or any more: sign-in, invitation, change password.
 * One header (the logo, optional actions, and the theme switch, which these screens need as much as the app does) and one centred card on
 * the page colour, so the three look like the same product in both themes. The card is the app's own `.card`.
 */
export function AuthShell({
  actions,
  homeLink = true,
  children,
}: {
  /** Buttons shown beside the theme switch in the header (a way back, or Log out). */
  actions?: ReactNode;
  /** Turn the logo into a link to the landing page. Off where nothing but the one task may be reached (the forced password change). */
  homeLink?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-slate-50">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        {homeLink ? (
          <Link href="/" aria-label={`${BRAND.name} home`} className="shrink-0 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500">
            <Logo />
          </Link>
        ) : (
          <div className="shrink-0">
            <Logo />
          </div>
        )}
        <div className="flex items-center gap-1">
          {actions}
          <ThemeToggle />
        </div>
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pt-6 pb-16 sm:pt-12">
        <div className="card w-full max-w-md p-6 sm:p-8">{children}</div>
      </main>
    </div>
  );
}

/** The title of an auth card: what this screen is, and one line saying what to do. */
export function AuthHeading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
      {children && <p className="mt-1 text-sm text-slate-500">{children}</p>}
    </div>
  );
}
