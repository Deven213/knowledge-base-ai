"use client";

import { useEffect, useState } from "react";
import { Building2, Plus, ScrollText } from "lucide-react";
import { api } from "@/lib/api";
import type { CreatedCustomerDTO, PlatformOrganizationDTO, SessionDTO } from "@/lib/types";
import { ResponsiveTable, RowsSkeleton, type TableColumn } from "../settings/ResponsiveTable";
import { TAB_LIST, TAB_SCROLLER, tabClass } from "../settings/SettingsTabs";
import { Alert, Badge, EmptyState, Field, formatDate, SectionCard, Spinner } from "../ui";
import { AuditPanel } from "./AuditPanel";
import { CredentialsCard } from "./CredentialsCard";
import { OrganizationPanel } from "./OrganizationPanel";

type Tab = "customers" | "audit";

function activationBadge(o: PlatformOrganizationDTO) {
  switch (o.activation.status) {
    case "pending":
      return <Badge tone="amber">Waiting for first sign-in</Badge>;
    case "expired":
      return <Badge tone="red">Temporary password expired</Badge>;
    case "none":
      return <Badge tone="red">No Customer Admin</Badge>;
    default:
      return null;
  }
}

/** One identifier per customer being created: if the same request is sent twice (a retry), the server creates nothing new. */
const newRequestId = () => globalThis.crypto.randomUUID();

/** A workspace's status: whether it is open or suspended, and where its Customer Admin is with their first sign-in. */
function StatusBadges({ o }: { o: PlatformOrganizationDTO }) {
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <Badge tone={o.status === "suspended" ? "red" : "green"}>{o.status === "suspended" ? "Suspended" : "Active"}</Badge>
      {activationBadge(o)}
    </span>
  );
}

/**
 * The Super Admin's console: every customer workspace, creating a customer with its first Customer Admin,
 * suspending workspaces, managing people, and the audit trail. Customer content is never shown. The page
 * is only a convenience: each request is checked on the server (platform:admin).
 */
export function PlatformConsole() {
  const [session, setSession] = useState<SessionDTO | null>(null);
  const [organizations, setOrganizations] = useState<PlatformOrganizationDTO[] | null>(null);
  const [reload, setReload] = useState(0);
  const [tab, setTab] = useState<Tab>("customers");
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [reference, setReference] = useState("");
  const [requestId, setRequestId] = useState(newRequestId);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<CreatedCustomerDTO | null>(null);
  const [deletedName, setDeletedName] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.me(), api.platformListOrganizations()])
      .then(([me, orgs]) => {
        if (cancelled) return;
        setSession(me);
        setOrganizations(orgs);
      })
      .catch((err: Error) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [reload]);

  async function createCustomer(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await api.platformCreateCustomer({ name, adminEmail, reference, requestId });
      setCreated(result);
      setName("");
      setAdminEmail("");
      setReference("");
      setRequestId(newRequestId()); // the next customer is a new request; a failed attempt keeps its id so a retry is recognised
      setCreating(false);
      setReload((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const customerColumns: TableColumn<PlatformOrganizationDTO>[] = [
    {
      id: "customer",
      header: "Customer",
      className: "max-w-0 w-1/3",
      cell: (o) => (
        <button
          type="button"
          className="block w-full min-w-0 rounded text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
          aria-label={`Open ${o.name}`}
          onClick={(e) => {
            e.stopPropagation(); // the row opens it too; one click must not open it twice
            setSelected(o.id);
          }}
        >
          <span className="block truncate font-medium text-slate-900" title={o.name}>
            {o.name}
          </span>
          {o.reference && <span className="block truncate text-xs text-slate-500">{o.reference}</span>}
        </button>
      ),
    },
    {
      id: "status",
      header: "Status",
      cell: (o) => (
        <div className="space-y-1">
          <StatusBadges o={o} />
          {o.activation.loginId && <p className="text-xs text-slate-500">login ID {o.activation.loginId}</p>}
        </div>
      ),
    },
    { id: "people", header: "People", className: "text-right tabular-nums", cell: (o) => o.memberCount },
    { id: "created", header: "Created", className: "whitespace-nowrap text-slate-500", cell: (o) => formatDate(o.createdAt) },
    { id: "signin", header: "Last sign-in", className: "whitespace-nowrap text-slate-500", cell: (o) => (o.lastLoginAt ? formatDate(o.lastLoginAt) : "No sign-ins yet") },
  ];

  return (
    <div className="space-y-6">
      <div className={TAB_SCROLLER}>
        <div className={TAB_LIST} role="tablist" aria-label="Super Admin sections">
          <button type="button" role="tab" aria-selected={tab === "customers"} className={tabClass(tab === "customers")} onClick={() => setTab("customers")}>
            <Building2 className="h-4 w-4" aria-hidden /> Customers
          </button>
          <button type="button" role="tab" aria-selected={tab === "audit"} className={tabClass(tab === "audit")} onClick={() => setTab("audit")}>
            <ScrollText className="h-4 w-4" aria-hidden /> Audit log
          </button>
        </div>
      </div>

      {tab === "audit" ? (
        <AuditPanel />
      ) : selected && session ? (
        <OrganizationPanel
          id={selected}
          session={session}
          onBack={() => setSelected(null)}
          onChanged={() => setReload((n) => n + 1)}
          onDeleted={(deleted) => {
            // Back to the list, which is refreshed so the deleted customer is gone from it.
            setSelected(null);
            setCreated(null);
            setDeletedName(deleted);
            setReload((n) => n + 1);
          }}
        />
      ) : (
        <>
          {error && (
            <div className="space-y-3">
              <Alert>{error}</Alert>
              {!organizations && (
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => {
                    setError(null);
                    setReload((n) => n + 1);
                  }}
                >
                  Try again
                </button>
              )}
            </div>
          )}
          {deletedName && (
            <Alert tone="green">
              <strong>{deletedName}</strong> was deleted, together with its data. The audit log keeps a record of it.{" "}
              <button type="button" className="font-medium underline" onClick={() => setDeletedName(null)}>
                Dismiss
              </button>
            </Alert>
          )}
          {created?.credentials && <CredentialsCard title={`${created.workspaceName} was created.`} credentials={created.credentials} onDismiss={() => setCreated(null)} />}
          {created && !created.credentials && (
            <Alert tone="amber">
              <strong>{created.workspaceName}</strong> had already been created by this request, so nothing new was made. Its temporary password was shown once and can&apos;t be shown again: open the
              workspace and use <strong>Reissue temporary password</strong> if it was lost.{" "}
              <button type="button" className="font-medium underline" onClick={() => setCreated(null)}>
                Dismiss
              </button>
            </Alert>
          )}

          {creating && (
            <SectionCard
              title="New customer"
              description="Creates an isolated workspace and the Customer Admin's account with a random temporary password, which is shown once on the next screen."
            >
              <form onSubmit={(e) => void createCustomer(e)} className="space-y-4">
                <div className="grid gap-4 md:grid-cols-3">
                  <Field label="Company / workspace name">
                    {(p) => <input className="input" required minLength={2} maxLength={100} value={name} onChange={(e) => setName(e.target.value)} {...p} />}
                  </Field>
                  <Field label="Customer Admin's email (their login ID)">
                    {(p) => <input className="input" type="email" required placeholder="admin@customer.com" value={adminEmail} onChange={(e) => setAdminEmail(e.target.value)} {...p} />}
                  </Field>
                  <Field label="Customer reference ID (optional)" hint="For your own records. It is never used to sign in.">
                    {(p) => <input className="input" maxLength={40} placeholder="e.g. CUST-0042" value={reference} onChange={(e) => setReference(e.target.value)} {...p} />}
                  </Field>
                </div>
                <p className="text-xs text-slate-500">
                  You send the login page, login ID and temporary password to the customer yourself; they must choose their own password at their first sign-in.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button type="submit" className="btn btn-dark" disabled={busy}>
                    {busy ? <Spinner className="h-4 w-4" /> : <Plus className="h-4 w-4" />} Create customer
                  </button>
                  <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setCreating(false)}>
                    Cancel
                  </button>
                </div>
              </form>
            </SectionCard>
          )}

          <SectionCard
            title="Customer workspaces"
            description={organizations ? `${organizations.length} workspace${organizations.length === 1 ? "" : "s"}` : "Loading…"}
            actions={
              <button type="button" className="btn btn-dark" onClick={() => setCreating(!creating)} aria-expanded={creating}>
                <Plus className="h-4 w-4" /> New customer
              </button>
            }
            flush
          >
            {!organizations && !error && <RowsSkeleton rows={4} label="Loading the customers…" />}
            {organizations && organizations.length === 0 && (
              <div className="border-t border-slate-100">
                <EmptyState icon={Building2} title="No customers yet">
                  Use New customer to create the first workspace and its Customer Admin.
                </EmptyState>
              </div>
            )}
            {organizations && organizations.length > 0 && (
              <ResponsiveTable
                label="Customer workspaces"
                rows={organizations}
                getKey={(o) => o.id}
                columns={customerColumns}
                onRowClick={(o) => setSelected(o.id)}
                renderCard={(o) => (
                  <button
                    type="button"
                    className="block w-full min-w-0 rounded text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
                    aria-label={`Open ${o.name}`}
                    onClick={() => setSelected(o.id)}
                  >
                    <span className="block truncate font-medium text-slate-900">{o.name}</span>
                    {o.reference && <span className="block truncate text-xs text-slate-500">{o.reference}</span>}
                    <span className="mt-2 block">
                      <StatusBadges o={o} />
                    </span>
                    <span className="mt-2 block text-xs text-slate-500">
                      {o.memberCount} {o.memberCount === 1 ? "person" : "people"} · created {formatDate(o.createdAt)} · {o.lastLoginAt ? `last sign-in ${formatDate(o.lastLoginAt)}` : "no sign-ins yet"}
                      {o.activation.loginId ? ` · login ID ${o.activation.loginId}` : ""}
                    </span>
                  </button>
                )}
              />
            )}
          </SectionCard>
        </>
      )}
    </div>
  );
}
