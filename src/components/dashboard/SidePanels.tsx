import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { Badge, SectionCard } from "@/components/ui";
import { PROVIDER_LABELS, type OrgRole, type SessionDTO, type StatsDTO } from "@/lib/types";

const ROLE_LABEL: Record<OrgRole, string> = { owner: "Owner", admin: "Administrator", member: "Member", doctor: "Doctor", viewer: "Viewer" };

/** A label and its value on one line, or stacked (`long`) for a value such as a model id or an email that would wrap badly beside its label. */
function Fact({ label, long = false, children }: { label: string; long?: boolean; children: ReactNode }) {
  return (
    <div className={long ? "py-2.5" : "flex items-baseline justify-between gap-4 py-2.5"}>
      <dt className="shrink-0 text-sm text-slate-500">{label}</dt>
      <dd className={long ? "mt-0.5 text-sm font-medium [overflow-wrap:anywhere] text-slate-900" : "min-w-0 text-right text-sm font-medium break-words text-slate-900"}>{children}</dd>
    </div>
  );
}

/** Which AI answers questions, whether it is ready, and which model reads the documents. */
export function AiStatusCard({ stats, settingsHref }: { stats: StatsDTO; settingsHref: string | null }) {
  return (
    <SectionCard
      title="AI status"
      actions={
        settingsHref && (
          <Link href={settingsHref} className="text-sm font-medium text-brand-600 hover:underline">
            AI Model Settings
          </Link>
        )
      }
    >
      <dl className="divide-y divide-slate-100">
        <Fact label="Provider">{PROVIDER_LABELS[stats.activeProvider]}</Fact>
        <Fact label="Status">
          <Badge tone={stats.activeProviderReady ? "green" : "amber"}>{stats.activeProviderReady ? "Ready" : "Not ready"}</Badge>
        </Fact>
        <Fact label="Answer model" long>
          {stats.activeModel ?? "Provider default"}
        </Fact>
        <Fact label="Search model" long>
          {stats.embeddingModel}
        </Fact>
      </dl>
    </SectionCard>
  );
}

/** The workspace this person is working in and their role in it. */
export function WorkspaceCard({ session }: { session: SessionDTO }) {
  const { organization, user, organizations } = session;
  return (
    <SectionCard title="Workspace">
      <dl className="divide-y divide-slate-100">
        <Fact label="Name">{organization.name}</Fact>
        <Fact label="Your role">
          <Badge tone="blue">{ROLE_LABEL[organization.role]}</Badge>
        </Fact>
        <Fact label="Signed in as" long>
          {user.displayName ? `${user.displayName}, ${user.email}` : user.email}
        </Fact>
        {organizations.length > 1 && <Fact label="Workspaces">{organizations.length}</Fact>}
      </dl>
    </SectionCard>
  );
}

export interface Shortcut {
  key: string;
  title: string;
  description: string;
  icon: LucideIcon;
  href?: string;
  onClick?: () => void;
}

/** Only what this person's features and permissions allow. */
export function ShortcutList({ shortcuts }: { shortcuts: Shortcut[] }) {
  if (shortcuts.length === 0) return null;
  const row = "flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-500";
  const body = (s: Shortcut) => (
    <>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
        <s.icon className="h-4 w-4" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-slate-900">{s.title}</span>
        <span className="block text-xs text-slate-500">{s.description}</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
    </>
  );
  return (
    <SectionCard title="Shortcuts" flush>
      <ul className="divide-y divide-slate-100 pb-1">
        {shortcuts.map((s) => (
          <li key={s.key}>
            {s.href ? (
              <Link href={s.href} className={row}>
                {body(s)}
              </Link>
            ) : (
              <button type="button" onClick={s.onClick} className={row}>
                {body(s)}
              </button>
            )}
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}
