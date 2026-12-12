"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ShieldCheck, SlidersHorizontal, ToggleRight, Users, type LucideIcon } from "lucide-react";

const TABS: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/settings/general", label: "General", icon: SlidersHorizontal },
  { href: "/settings/team", label: "Team", icon: Users },
  { href: "/settings/features", label: "Feature Management", icon: ToggleRight },
  { href: "/settings/security", label: "Security", icon: ShieldCheck },
];

/**
 * The tab strip's look, shared with the Super Admin console so both read the same. The scroller lets a long row slide sideways on a
 * phone *inside itself* (the page never scrolls sideways; its own scrollbar is hidden, see SettingsTabs for the fade that hints at
 * more); the line under the tabs is drawn by the list inside it, so the active tab's thicker underline can overlap it unclipped.
 */
export const TAB_SCROLLER = "overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";
export const TAB_LIST = "flex w-max min-w-full gap-1 border-b border-slate-200";
export const tabClass = (active: boolean) =>
  `-mb-px inline-flex shrink-0 items-center gap-2 border-b-2 px-3.5 py-2.5 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-500 ${
    active ? "border-brand-600 text-brand-700" : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800"
  }`;

/**
 * The four Settings pages. This row is the only way between them (the sidebar has one "Settings" entry), so the current page is
 * marked with colour, an underline and `aria-current`, and on a narrow screen the row scrolls with the current tab kept in view
 * and its far edge fading out while there is more to scroll to.
 */
export function SettingsTabs() {
  const pathname = usePathname();
  const scroller = useRef<HTMLElement>(null);
  const [moreAhead, setMoreAhead] = useState(false);

  const measure = useCallback(() => {
    const row = scroller.current;
    if (row) setMoreAhead(row.scrollLeft + row.clientWidth < row.scrollWidth - 1);
  }, []);

  // On a phone the row is wider than the screen: bring the current tab into the middle so the person can see where they are.
  useEffect(() => {
    const row = scroller.current;
    const current = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (row && current && row.scrollWidth > row.clientWidth) row.scrollLeft = current.offsetLeft - (row.clientWidth - current.offsetWidth) / 2;
    const first = requestAnimationFrame(measure); // after the scroll above has settled, and never synchronously inside the effect
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(first);
      window.removeEventListener("resize", measure);
    };
  }, [pathname, measure]);

  return (
    <nav
      ref={scroller}
      aria-label="Settings"
      onScroll={measure}
      className={`mb-6 ${TAB_SCROLLER}`}
      style={moreAhead ? { maskImage: "linear-gradient(to right, black calc(100% - 36px), transparent)" } : undefined}
    >
      <div className={TAB_LIST}>
        {TABS.map((t) => {
          const active = pathname === t.href;
          return (
            <Link key={t.href} href={t.href} aria-current={active ? "page" : undefined} className={tabClass(active)}>
              <t.icon className="h-4 w-4 shrink-0" aria-hidden />
              {t.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
