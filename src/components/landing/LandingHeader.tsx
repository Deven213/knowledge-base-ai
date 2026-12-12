"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Menu, X } from "lucide-react";
import { Logo } from "../Logo";
import { ThemeToggle } from "../theme/ThemeToggle";

const NAV = [
  { href: "#features", label: "Features" },
  { href: "#how-it-works", label: "How it works" },
  { href: "#sources", label: "Sources" },
  { href: "#ai-models", label: "AI Models" },
];

/**
 * Public header: section links, the theme switch, Sign In and the one main action ("Open app" when already signed in, "Try Demo" when the
 * deployment shows a demo account, otherwise "Get started" which goes to sign-in). The theme switch stays in the bar at every width, so on a
 * phone it is reachable without opening the menu.
 */
export function LandingHeader({ signedIn, demoAvailable = false }: { signedIn: boolean; demoAvailable?: boolean }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);

  const actions = signedIn ? (
    <Link href="/app" className="btn btn-dark whitespace-nowrap">
      Open app <ArrowRight className="h-4 w-4" aria-hidden />
    </Link>
  ) : (
    <>
      <Link href="/login" className="btn btn-ghost whitespace-nowrap">
        Sign In
      </Link>
      <Link href="/login" className="btn btn-dark whitespace-nowrap">
        {demoAvailable ? "Try Demo" : "Get started"}
      </Link>
    </>
  );

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link href="/" aria-label="Home" className="shrink-0 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500" onClick={() => setOpen(false)}>
          <Logo />
        </Link>
        <nav aria-label="Main" className="hidden items-center gap-1 lg:flex">
          {NAV.map((n) => (
            <a key={n.href} href={n.href} className="rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500">
              {n.label}
            </a>
          ))}
        </nav>
        <div className="flex shrink-0 items-center gap-1">
          <div className="hidden items-center gap-1 lg:flex">{actions}</div>
          <ThemeToggle />
          <button
            type="button"
            className="btn btn-ghost h-9 w-9 p-0 lg:hidden"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            aria-controls="landing-menu"
            onClick={() => setOpen((o) => !o)}
          >
            {open ? <X className="h-5 w-5" aria-hidden /> : <Menu className="h-5 w-5" aria-hidden />}
          </button>
        </div>
      </div>
      {open && (
        <div id="landing-menu" className="border-t border-slate-200 bg-white px-4 pt-2 pb-4 lg:hidden">
          <nav aria-label="Main" className="flex flex-col">
            {NAV.map((n) => (
              <a key={n.href} href={n.href} onClick={() => setOpen(false)} className="rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
                {n.label}
              </a>
            ))}
          </nav>
          <div className="mt-3 grid grid-cols-2 gap-2 [&>a]:justify-center [&>a:only-child]:col-span-2">{actions}</div>
        </div>
      )}
    </header>
  );
}
