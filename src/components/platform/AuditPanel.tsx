"use client";

import { useEffect, useState } from "react";
import { RefreshCw, ScrollText } from "lucide-react";
import { api } from "@/lib/api";
import type { AuditEntryDTO } from "@/lib/types";
import { ResponsiveTable, RowsSkeleton, type TableColumn } from "../settings/ResponsiveTable";
import { Alert, Badge, EmptyState, formatDate, SectionCard, Spinner } from "../ui";

const PAGE = 100;

const ACTION_LABEL: Record<string, string> = {
  "platform.organizations.list": "Viewed the customer list",
  "platform.organization.view": "Viewed a workspace",
  "platform.organization.create": "Created a customer workspace",
  "platform.organization.suspend": "Suspended a workspace",
  "platform.organization.reactivate": "Reactivated a workspace",
  "platform.organization.delete": "Deleted a customer workspace",
  "platform.owner.recover": "Repaired the owner account from the server",
  "platform.customer_admin.add": "Added a Customer Admin",
  "platform.customer_admin.invite": "Issued a Customer Admin invitation link (earlier onboarding)",
  "platform.credentials.reissue": "Issued a new temporary password",
  "platform.credentials.revoke": "Revoked a temporary password",
  "platform.invitation.revoke": "Revoked an invitation",
  "platform.user.disable": "Disabled an account",
  "platform.user.enable": "Enabled an account",
  "platform.audit.view": "Viewed the audit log",
  "platform.access_denied": "Blocked a Super Admin request",
  "auth.platform_admin.login": "Super Admin signed in",
  "auth.invitation.accept": "Accepted an invitation",
  "auth.password.change": "Chose a new password",
  "auth.mfa.enable": "Turned on two-step verification",
  "auth.mfa.disable": "Turned off two-step verification",
  "auth.mfa.recovery_codes.regenerate": "Made new recovery codes",
  "auth.mfa.recovery_code.use": "Signed in with a recovery code",
  "auth.mfa.verify_failed": "Wrong two-step code at sign-in",
  "platform.user.mfa_reset": "Removed a person's two-step verification",
  "org.invitation.create": "Invited a person",
  "org.invitation.revoke": "Withdrew an invitation",
  "org.member.role_change": "Changed a role",
  "org.member.remove": "Removed a person",
};

const detailText = (details: AuditEntryDTO["details"]) =>
  Object.entries(details)
    .map(([k, v]) => `${k}: ${String(v)}`)
    .join(", ");

/** What was done, in plain words, and to what (a workspace or an account) when it was about one. */
function Action({ entry }: { entry: AuditEntryDTO }) {
  return (
    <p className="text-sm">
      <span className="font-medium text-slate-900">{ACTION_LABEL[entry.action] ?? entry.action}</span>
      {entry.targetLabel ? <span className="text-slate-600"> · {entry.targetLabel}</span> : null}
    </p>
  );
}

/** The audit trail (newest first). Append-only on the server: nothing here can be edited or removed. */
export function AuditPanel() {
  const [entries, setEntries] = useState<AuditEntryDTO[] | null>(null);
  const [reload, setReload] = useState(0);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .platformAuditLog({ limit: PAGE })
      .then((e) => {
        if (cancelled) return;
        setEntries(e);
        setMore(e.length === PAGE);
      })
      .catch((err: Error) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [reload]);

  async function loadOlder() {
    if (!entries?.length) return;
    setLoadingMore(true);
    try {
      const older = await api.platformAuditLog({ limit: PAGE, before: entries[entries.length - 1]!.id });
      setEntries([...entries, ...older]);
      setMore(older.length === PAGE);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoadingMore(false);
    }
  }

  const columns: TableColumn<AuditEntryDTO>[] = [
    { id: "when", header: "When", className: "whitespace-nowrap text-xs text-slate-500", cell: (e) => formatDate(e.at, true) },
    { id: "action", header: "Action", className: "max-w-0 w-1/3", cell: (e) => <Action entry={e} /> },
    {
      id: "by",
      header: "By",
      className: "max-w-0 w-1/5",
      cell: (e) => (
        <>
          <p className="truncate text-sm" title={e.actorEmail ?? undefined}>
            {e.actorEmail ?? "unknown"}
          </p>
          {e.ip && <p className="truncate text-xs text-slate-500">{e.ip}</p>}
        </>
      ),
    },
    {
      id: "details",
      header: "Details",
      className: "max-w-0 w-1/4 text-xs text-slate-500",
      cell: (e) => {
        const text = detailText(e.details);
        return text ? (
          <p className="truncate" title={text}>
            {text}
          </p>
        ) : null;
      },
    },
    { id: "outcome", header: "Result", className: "text-right", cell: (e) => (e.outcome === "success" ? <span className="text-xs text-slate-500">Success</span> : <Badge tone="red">{e.outcome}</Badge>) },
  ];

  return (
    <SectionCard
      title="Audit log"
      description="Super Admin access and administrative changes. Records can't be edited or deleted, and never contain passwords or setup links."
      actions={
        <button
          type="button"
          className="btn btn-outline"
          onClick={() => {
            setEntries(null);
            setError(null);
            setReload((n) => n + 1);
          }}
        >
          <RefreshCw className="h-4 w-4" /> Refresh
        </button>
      }
      flush
    >
      {error && (
        <div className="px-5 pb-4">
          <Alert>{error}</Alert>
        </div>
      )}
      {!entries && !error && <RowsSkeleton rows={5} label="Loading the audit log…" />}
      {entries && entries.length === 0 && (
        <div className="border-t border-slate-100">
          <EmptyState icon={ScrollText} title="Nothing recorded yet.">
            Super Admin sign-ins and changes to customers appear here as they happen.
          </EmptyState>
        </div>
      )}
      {entries && entries.length > 0 && (
        <ResponsiveTable
          label="Audit log"
          rows={entries}
          getKey={(e) => e.id}
          columns={columns}
          renderCard={(e) => (
            <div className="space-y-1">
              <div className="flex items-start justify-between gap-3">
                <Action entry={e} />
                {e.outcome !== "success" && <Badge tone="red">{e.outcome}</Badge>}
              </div>
              <p className="text-xs text-slate-500">{formatDate(e.at, true)}</p>
              <p className="text-xs break-words text-slate-500">
                by {e.actorEmail ?? "unknown"}
                {e.ip ? ` · ${e.ip}` : ""}
                {Object.keys(e.details).length > 0 ? ` · ${detailText(e.details)}` : ""}
              </p>
            </div>
          )}
        />
      )}
      {more && (
        <div className="border-t border-slate-100 p-3 text-center">
          <button type="button" className="btn btn-outline" disabled={loadingMore} onClick={() => void loadOlder()}>
            {loadingMore ? <Spinner className="h-4 w-4" /> : null} Load older entries
          </button>
        </div>
      )}
    </SectionCard>
  );
}
