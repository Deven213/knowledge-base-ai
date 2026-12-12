"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronRight, ShieldCheck, ToggleRight, Users, type LucideIcon } from "lucide-react";
import { Alert, Badge, SectionCard, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { OrgRole, SessionDTO } from "@/lib/types";

const ROLE_LABEL: Record<OrgRole, string> = { owner: "Owner", admin: "Administrator", member: "Member", doctor: "Doctor", viewer: "Viewer" };

/** Where each kind of change is made. Nothing here is a setting of its own: the page only points at the places that are. */
const PLACES: { href: string; title: string; text: string; icon: LucideIcon }[] = [
  { href: "/settings/team", title: "Team", text: "Invite people and choose what each of them can do.", icon: Users },
  { href: "/settings/features", title: "Feature Management", text: "Turn modules on or off for this workspace.", icon: ToggleRight },
  { href: "/settings/security", title: "Security", text: "Two-step verification and your password.", icon: ShieldCheck },
];

/** The workspace you are in (read from your session) and where to change things. There are no other general options yet. */
export default function GeneralSettingsPage() {
  const [session, setSession] = useState<SessionDTO | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .me()
      .then((me) => !cancelled && setSession(me))
      .catch((err: Error) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <SectionCard title="This workspace" description="What you are signed in to. These details are read-only.">
        {error ? (
          <Alert>{error}</Alert>
        ) : !session ? (
          <div aria-busy="true" className="space-y-4">
            <span className="sr-only">Loading workspace details…</span>
            {[0, 1, 2].map((i) => (
              <div key={i} className="space-y-1.5">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-4 w-48 max-w-full" />
              </div>
            ))}
          </div>
        ) : (
          <dl className="space-y-4 text-sm">
            <div>
              <dt className="text-xs font-medium text-slate-500">Workspace</dt>
              <dd className="mt-0.5 font-medium text-slate-900">{session.organization.name}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Your role</dt>
              <dd className="mt-1">
                <Badge tone="blue">{ROLE_LABEL[session.organization.role]}</Badge>
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Signed in as</dt>
              <dd className="mt-0.5 break-all text-slate-900">{session.user.email}</dd>
            </div>
          </dl>
        )}
      </SectionCard>

      <SectionCard title="Where to change things" description="There are no other general options yet. These pages cover everything you can change." flush>
        <ul className="divide-y divide-slate-100 border-t border-slate-100">
          {PLACES.map(({ href, title, text, icon: Icon }) => (
            <li key={href}>
              <Link href={href} className="flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-500">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                  <Icon className="h-4 w-4" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-slate-900">{title}</span>
                  <span className="block text-sm text-slate-500">{text}</span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
        <p className="border-t border-slate-100 px-5 py-3.5 text-xs text-slate-500">
          API keys for the AI provider and for Google or Microsoft are never typed into the app. They stay in the server&apos;s <code className="font-mono">.env</code> file.
        </p>
      </SectionCard>
    </div>
  );
}
