"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Building2, ChevronDown, Menu, MessageSquare, Settings, X } from "lucide-react";
import { useFeatures } from "../features/FeatureProvider";
import { Logo } from "../Logo";
import { LogoutButton } from "../LogoutButton";
import { ThemeToggle } from "../theme/ThemeToggle";
import { WorkspaceSwitcher } from "./WorkspaceSwitcher";
import { INTEGRATION_META } from "@/lib/integrations";
import { ADMIN_SECTIONS, sectionHref, type AdminSection } from "./nav";

const linkClass = (active: boolean) =>
  `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
    active ? "bg-brand-50 text-brand-700" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
  }`;

/** A quiet heading over a group of links. */
function GroupLabel({ children }: { children: string }) {
  return <p className="mt-4 mb-1 px-3 text-[11px] font-semibold tracking-wide text-slate-500 uppercase first:mt-0">{children}</p>;
}

/** A section with child pages (e.g. Integrations): parent link, expand/collapse, and the children it allows. */
function SectionGroup({ section, onNavigate }: { section: AdminSection; onNavigate?: () => void }) {
  const pathname = usePathname();
  const features = useFeatures();
  const href = sectionHref(section);
  const inSection = pathname === href || pathname.startsWith(`${href}/`);
  const [expanded, setExpanded] = useState<boolean | null>(null);
  const open = expanded ?? inSection;
  const Icon = section.icon;
  const children = (section.children ?? []).filter((c) => features[c.feature]);
  return (
    <div>
      <div className="flex items-center gap-1">
        <Link href={href} onClick={onNavigate} aria-current={pathname === href ? "page" : undefined} className={`${linkClass(pathname === href)} flex-1`}>
          <Icon className="h-4 w-4 shrink-0" />
          <span className="flex-1 truncate">{section.label}</span>
        </Link>
        {children.length > 0 && (
          <button
            type="button"
            className="btn btn-ghost p-2"
            aria-expanded={open}
            aria-label={`${open ? "Collapse" : "Expand"} ${section.label}`}
            onClick={() => setExpanded(!open)}
          >
            <ChevronDown className={`h-4 w-4 transition-transform ${open ? "" : "-rotate-90"}`} />
          </button>
        )}
      </div>
      {open && children.length > 0 && (
        <div className="mt-0.5 ml-5 flex flex-col gap-0.5 border-l border-slate-200 pl-2">
          {children.map((c) => {
            const active = pathname === c.href || pathname.startsWith(`${c.href}/`);
            const ChildIcon = c.icon;
            return (
              <Link
                key={c.href}
                href={c.href}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-2 rounded-md px-2.5 py-1.5 text-sm ${
                  active ? "bg-brand-50 font-medium text-brand-700" : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                <ChildIcon className="h-4 w-4 shrink-0" />
                {c.label}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** The signed-in person's workspace, for the sidebar footer. */
export interface WorkspaceInfo {
  currentId: string;
  name: string;
  /** Plain-language role, e.g. "Owner". */
  roleLabel: string;
  all: { id: string; name: string }[];
  /** Super Admin: shows the customer console link. (Only a convenience: the server checks every platform request.) */
  isPlatformAdmin: boolean;
  /** The Doctor role: shows the Consultations link. (Only a convenience: the page and the API check the role on the server.) */
  canConsult: boolean;
}

/** Day-to-day work. Everything that is configuration or administration sits in the groups below, so this list stays short. */
const WORK_SLUGS = ["", "consultations", "documents", "integrations"];
/** Choosing how the AI answers. */
const CONFIGURE_SLUGS = ["ai-models"];

function SectionLink({ section, pathname, onNavigate }: { section: AdminSection; pathname: string; onNavigate?: () => void }) {
  const href = sectionHref(section);
  const active = href === "/admin" ? pathname === "/admin" : pathname.startsWith(href);
  const Icon = section.icon;
  return (
    <Link href={href} onClick={onNavigate} aria-current={active ? "page" : undefined} className={linkClass(active)}>
      <Icon className="h-4 w-4 shrink-0" />
      <span className="flex-1 truncate">{section.label}</span>
      {section.status === "soon" && <span className="rounded bg-slate-100 px-1.5 py-px text-[10px] font-semibold tracking-wide text-slate-500 uppercase">Soon</span>}
    </Link>
  );
}

function NavLinks({ onNavigate, isPlatformAdmin, canConsult }: { onNavigate?: () => void; isPlatformAdmin: boolean; canConsult: boolean }) {
  const pathname = usePathname();
  const features = useFeatures();
  const inSettings = pathname.startsWith("/settings");
  const inPlatform = pathname.startsWith("/platform");
  // Only sections whose feature is available (switched on and dependencies on); the Consultations link only for a Doctor.
  const visible = ADMIN_SECTIONS.filter((section) => features[section.feature] && (!section.doctorOnly || canConsult));
  const bySlug = (slugs: string[]) => slugs.map((slug) => visible.find((s) => s.slug === slug)).filter((s): s is AdminSection => !!s);
  const work = bySlug(WORK_SLUGS);
  const configure = bySlug(CONFIGURE_SLUGS);
  // Modules that are switched on but not built yet. They are collected in one collapsed group so they never crowd the real ones.
  const placed = new Set([...WORK_SLUGS, ...CONFIGURE_SLUGS]);
  const soon = visible.filter((s) => !placed.has(s.slug));
  const inSoon = soon.some((s) => pathname.startsWith(sectionHref(s)));

  return (
    <nav className="flex flex-col gap-0.5" aria-label="Main">
      {work.map((section) => (section.children ? <SectionGroup key={section.slug} section={section} onNavigate={onNavigate} /> : <SectionLink key={section.slug} section={section} pathname={pathname} onNavigate={onNavigate} />))}

      <GroupLabel>Configure</GroupLabel>
      {configure.map((section) => (
        <SectionLink key={section.slug} section={section} pathname={pathname} onNavigate={onNavigate} />
      ))}
      {/* Settings is not feature-managed: always visible. Its pages (General, Team, Feature Management, Security) are the tabs on the page itself. */}
      <Link href="/settings/features" onClick={onNavigate} aria-current={inSettings ? "page" : undefined} className={linkClass(inSettings)}>
        <Settings className="h-4 w-4 shrink-0" />
        <span className="flex-1">Settings</span>
      </Link>

      {/* The Super Admin's customer console: platform administrators only. */}
      {isPlatformAdmin && (
        <>
          <GroupLabel>Platform</GroupLabel>
          <Link href="/platform" onClick={onNavigate} aria-current={inPlatform ? "page" : undefined} className={linkClass(inPlatform)}>
            <Building2 className="h-4 w-4 shrink-0" />
            <span className="flex-1">Customers</span>
          </Link>
        </>
      )}

      {soon.length > 0 && (
        <details className="group mt-4" open={inSoon}>
          <summary className="flex cursor-pointer list-none items-center justify-between rounded-lg px-3 py-1.5 text-[11px] font-semibold tracking-wide text-slate-500 uppercase hover:text-slate-700 [&::-webkit-details-marker]:hidden">
            Coming soon
            <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <div className="mt-0.5 flex flex-col gap-0.5">
            {soon.map((section) => (
              <SectionLink key={section.slug} section={section} pathname={pathname} onNavigate={onNavigate} />
            ))}
          </div>
        </details>
      )}
    </nav>
  );
}

/** On an integration's page, Open Chat starts a chat with that integration's content selected. */
const CHAT_SOURCE_BY_PAGE: [string, string][] = [
  [INTEGRATION_META.website.href, "website"],
  [INTEGRATION_META.google_drive.href, "google_drive"],
  [INTEGRATION_META.onedrive.href, "onedrive"],
];

function SidebarBody({ onNavigate, userEmail, workspace }: { onNavigate?: () => void; userEmail: string; workspace: WorkspaceInfo }) {
  const chatAvailable = useFeatures().chat;
  const pathname = usePathname();
  const source = CHAT_SOURCE_BY_PAGE.find(([href]) => pathname === href || pathname.startsWith(`${href}/`))?.[1];
  const chatHref = source ? `/chat?source=${source}` : "/chat";
  return (
    <div className="flex h-full flex-col">
      <div className="px-5 pt-5 pb-1">
        <Logo />
      </div>
      {chatAvailable && (
        <div className="px-3 pt-4">
          <Link href={chatHref} onClick={onNavigate} className="btn btn-dark w-full">
            <MessageSquare className="h-4 w-4" /> Open chat
          </Link>
        </div>
      )}
      <div className="flex-1 overflow-y-auto px-3 py-4">
        <NavLinks onNavigate={onNavigate} isPlatformAdmin={workspace.isPlatformAdmin} canConsult={workspace.canConsult} />
      </div>
      <WorkspaceSwitcher currentId={workspace.currentId} workspaces={workspace.all} />
      <div className="flex items-center gap-2 border-t border-slate-200 px-4 py-3">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-200 text-xs font-semibold text-slate-700" aria-hidden>
          {userEmail.charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-slate-800" title={workspace.name}>
            {workspace.name}
          </p>
          <p className="truncate text-xs text-slate-500" title={userEmail}>
            {workspace.roleLabel} · {userEmail}
          </p>
        </div>
        <ThemeToggle className="h-8 w-8" />
        <LogoutButton compact />
      </div>
    </div>
  );
}

export function AdminSidebar({ userEmail, workspace }: { userEmail: string; workspace: WorkspaceInfo }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {/* Desktop */}
      <aside className="sticky top-0 hidden h-screen w-72 shrink-0 border-r border-slate-200 bg-white lg:block">
        <SidebarBody userEmail={userEmail} workspace={workspace} />
      </aside>

      {/* Mobile and tablet: a top bar with the menu, the logo and the theme switch; the menu opens as a drawer. */}
      <div className="sticky top-0 z-30 flex items-center gap-2 border-b border-slate-200 bg-white px-3 py-2.5 lg:hidden">
        <button type="button" className="btn btn-ghost p-2" aria-label="Open menu" onClick={() => setOpen(true)}>
          <Menu className="h-5 w-5" />
        </button>
        <Logo />
        <div className="ml-auto">
          <ThemeToggle />
        </div>
      </div>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-white shadow-xl">
            <button type="button" className="btn btn-ghost absolute top-3 right-3 p-1.5" aria-label="Close menu" onClick={() => setOpen(false)}>
              <X className="h-4 w-4" />
            </button>
            <SidebarBody userEmail={userEmail} workspace={workspace} onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}
    </>
  );
}
