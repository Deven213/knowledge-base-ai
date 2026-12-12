"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, Lock, Mail, Trash2, UserPlus } from "lucide-react";
import { api } from "@/lib/api";
import type { CreatedInvitationDTO, InvitationDTO, MemberDTO, OrgRole, SessionDTO } from "@/lib/types";
import { canChangeRole, invitableRoles, ROLES } from "@/server/authz/permissions";
import { ConfirmDialog } from "../ConfirmDialog";
import { Alert, Badge, EmptyState, Field, formatDate, SectionCard, Spinner } from "../ui";
import { ResponsiveTable, RowsSkeleton, type TableColumn } from "./ResponsiveTable";

const ROLE_LABEL: Record<OrgRole, string> = { owner: "Owner", admin: "Administrator", member: "Member", doctor: "Doctor", viewer: "Viewer" };
const ROLE_HELP: Record<OrgRole, string> = {
  owner: "Full control of the workspace.",
  admin: "Manages the team, integrations and documents.",
  member: "Uploads documents and chats.",
  doctor: "Records consultations and reviews their own clinical notes. Nobody else can open them.",
  viewer: "Chats and reads documents.",
};
const INVITATION_STATUS: Record<InvitationDTO["status"], { label: string; tone: "amber" | "green" | "slate" }> = {
  pending: { label: "Pending", tone: "amber" },
  accepted: { label: "Accepted", tone: "green" },
  revoked: { label: "Revoked", tone: "slate" },
  expired: { label: "Expired", tone: "slate" },
};
/** The most invitations listed: older ones are history, not something to act on. */
const MAX_INVITATIONS = 20;

/** Who a row is about: the name (or the email when there is none), the email under it, and a "You" mark on your own row. */
function Person({ member, you }: { member: MemberDTO; you: boolean }) {
  const name = member.displayName || member.email;
  return (
    <div className="min-w-0">
      <p className="flex min-w-0 items-center gap-2 text-sm font-medium text-slate-900">
        <span className="truncate" title={name}>
          {name}
        </span>
        {you && <Badge tone="blue">You</Badge>}
        {member.status === "disabled" && <Badge tone="red">Disabled</Badge>}
      </p>
      {member.displayName && (
        <p className="truncate text-xs text-slate-500" title={member.email}>
          {member.email}
        </p>
      )}
    </div>
  );
}

/**
 * People and invitations of the current workspace. Everything shown is for the signed-in person's own
 * workspace only. The choices offered follow the same rules the server enforces (you can't grant a role above
 * your own, only an owner can change an owner); the server still checks every request.
 */
export function TeamManagement() {
  const [session, setSession] = useState<SessionDTO | null>(null);
  const [members, setMembers] = useState<MemberDTO[] | null>(null);
  const [invitations, setInvitations] = useState<InvitationDTO[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedInvitationDTO | null>(null);
  const [copied, setCopied] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Exclude<OrgRole, "owner">>("member");
  /** The person whose removal is waiting for the administrator's confirmation. */
  const [removing, setRemoving] = useState<MemberDTO | null>(null);

  const actorRole = session?.organization.role;
  const canManage = !!session?.permissions.includes("members:manage");

  /** Everything the page needs, fetched without touching state. Only people who may manage the team ask for the member list. */
  const fetchTeam = useCallback(async () => {
    const me = await api.me();
    if (!me.permissions.includes("members:manage")) return { me, members: [] as MemberDTO[], invitations: [] as InvitationDTO[] };
    const [members, invitations] = await Promise.all([api.listMembers(), api.listInvitations()]);
    return { me, members, invitations };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchTeam()
      .then((r) => {
        if (cancelled) return;
        setSession(r.me);
        setMembers(r.members);
        setInvitations(r.invitations);
      })
      .catch((err: Error) => {
        if (cancelled) return;
        setError(err.message);
        setMembers([]);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchTeam]);

  async function run(key: string, action: () => Promise<void>) {
    setBusy(key);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const invite = (e: React.FormEvent) => {
    e.preventDefault();
    void run("invite", async () => {
      const result = await api.createInvitation(email, role);
      setCreated(result);
      setCopied(false);
      setEmail("");
      setInvitations(await api.listInvitations());
    });
  };

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false); // the field is selectable, so the link can still be copied by hand
    }
  }

  // Nothing can be shown without knowing who is asking: say what went wrong rather than wait for ever.
  if (!session && error) return <Alert>{error}</Alert>;
  if (members === null || !session) {
    return (
      <SectionCard title="People" flush>
        <RowsSkeleton label="Loading the team…" />
      </SectionCard>
    );
  }

  if (!canManage) {
    return (
      <div className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <section className="card">
          <EmptyState icon={Lock} title="Only administrators manage the team">
            Your role in <strong>{session.organization.name}</strong> is {ROLE_LABEL[session.organization.role].toLowerCase()}. Only administrators and owners can manage the team. Ask one of them if someone should be added or
            changed.
          </EmptyState>
        </section>
      </div>
    );
  }

  const myRole = actorRole!;
  const orgName = session.organization.name;
  const ownerCount = members.filter((m) => m.role === "owner").length;
  // The server refuses to demote or remove the last owner, so don't offer it.
  const isLastOwner = (m: MemberDTO) => m.role === "owner" && ownerCount <= 1;
  const assignable = (target: MemberDTO) => (isLastOwner(target) ? [] : ROLES.filter((r) => canChangeRole(myRole, target.role, r)));
  const canRemove = (m: MemberDTO) => !isLastOwner(m) && canChangeRole(myRole, m.role, null);

  /** The role control of a row: a menu when this person may change it, otherwise a plain badge (with the reason for the last owner). */
  const roleControl = (m: MemberDTO) => {
    const options = assignable(m);
    if (options.length === 0) {
      return (
        <span title={isLastOwner(m) ? "A workspace always needs an owner. Make someone else an owner first." : undefined} className="inline-flex">
          <Badge tone="slate">{ROLE_LABEL[m.role]}</Badge>
        </span>
      );
    }
    return (
      <select
        className="input w-full text-sm sm:w-44"
        aria-label={`Role of ${m.email}`}
        value={m.role}
        disabled={busy !== null}
        onChange={(e) => void run(`role-${m.userId}`, async () => setMembers(await api.changeMemberRole(m.userId, e.target.value as OrgRole)))}
      >
        {options.map((r) => (
          <option key={r} value={r}>
            {ROLE_LABEL[r]}
          </option>
        ))}
      </select>
    );
  };

  const removeButton = (m: MemberDTO, withLabel: boolean) =>
    canRemove(m) ? (
      <button
        type="button"
        className={`btn btn-ghost text-slate-500 hover:text-red-700 ${withLabel ? "btn-sm" : "p-2.5"}`}
        aria-label={`Remove ${m.email}`}
        disabled={busy !== null}
        onClick={() => setRemoving(m)}
      >
        <Trash2 className="h-4 w-4" aria-hidden /> {withLabel && "Remove"}
      </button>
    ) : null;

  const memberColumns: TableColumn<MemberDTO>[] = [
    { id: "person", header: "Person", className: "max-w-0 w-2/5", cell: (m) => <Person member={m} you={m.userId === session.user.id} /> },
    { id: "role", header: "Role", cell: roleControl },
    { id: "joined", header: "Joined", className: "whitespace-nowrap text-slate-500", cell: (m) => formatDate(m.joinedAt) },
    { id: "actions", header: <span className="sr-only">Actions</span>, className: "w-px text-right", cell: (m) => removeButton(m, false) },
  ];

  const invitationList = invitations.slice(0, MAX_INVITATIONS);
  const invitationColumns: TableColumn<InvitationDTO>[] = [
    {
      id: "email",
      header: "Email",
      className: "max-w-0 w-2/5",
      cell: (i) => (
        <p className="truncate text-sm font-medium text-slate-900" title={i.email}>
          {i.email}
        </p>
      ),
    },
    { id: "role", header: "Role", cell: (i) => ROLE_LABEL[i.role] },
    {
      id: "status",
      header: "Status",
      cell: (i) => (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Badge tone={INVITATION_STATUS[i.status].tone}>{INVITATION_STATUS[i.status].label}</Badge>
          {i.status === "pending" && <span className="text-xs whitespace-nowrap text-slate-500">expires {formatDate(i.expiresAt)}</span>}
        </div>
      ),
    },
    { id: "sent", header: "Invited", className: "whitespace-nowrap text-slate-500", cell: (i) => formatDate(i.createdAt) },
    { id: "actions", header: <span className="sr-only">Actions</span>, className: "w-px text-right", cell: (i) => revokeButton(i) },
  ];

  function revokeButton(i: InvitationDTO) {
    if (i.status !== "pending") return null;
    return (
      <button
        type="button"
        className="btn btn-outline btn-sm"
        aria-label={`Revoke the invitation for ${i.email}`}
        disabled={busy !== null}
        onClick={() => void run(`revoke-${i.id}`, async () => (await api.revokeInvitation(i.id), setInvitations(await api.listInvitations())))}
      >
        Revoke
      </button>
    );
  }

  return (
    <div className="space-y-6">
      {error && <Alert>{error}</Alert>}

      <SectionCard
        title={`People in ${orgName}`}
        description={`${members.length} member${members.length === 1 ? "" : "s"}. Documents are shared with everyone here; chats stay private to their author.`}
        flush
      >
        <ResponsiveTable
          label={`Members of ${orgName}`}
          rows={members}
          getKey={(m) => m.userId}
          columns={memberColumns}
          renderCard={(m) => (
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <Person member={m} you={m.userId === session.user.id} />
                <span className="shrink-0 pt-0.5 text-xs text-slate-500">Joined {formatDate(m.joinedAt)}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1 sm:flex-none">{roleControl(m)}</div>
                {removeButton(m, true)}
              </div>
            </div>
          )}
        />
      </SectionCard>

      <SectionCard title="Invite someone" description="Creates a single-use link for one email address. Send it to them yourself; it expires in a few days.">
        <form onSubmit={invite} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_14rem]">
            <Field label="Email address">
              {(p) => <input className="input" type="email" required placeholder="colleague@company.com" value={email} onChange={(e) => setEmail(e.target.value)} {...p} />}
            </Field>
            <Field label="Role" hint={ROLE_HELP[role]}>
              {(p) => (
                <select className="input" value={role} onChange={(e) => setRole(e.target.value as Exclude<OrgRole, "owner">)} {...p}>
                  {invitableRoles(myRole).map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABEL[r]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          <button type="submit" className="btn btn-dark w-full sm:w-auto" disabled={busy !== null}>
            {busy === "invite" ? <Spinner className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />} Create invitation
          </button>
        </form>

        {created && (
          <div className="mt-5">
            <Alert tone="green">
              <p className="font-medium">Invitation for {created.invitation.email} created. Copy the link now: it is shown only once.</p>
              <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
                <input className="input flex-1 font-mono text-xs" readOnly value={created.url} aria-label="Invitation link" onFocus={(e) => e.currentTarget.select()} />
                <button type="button" className="btn btn-outline shrink-0" onClick={() => void copyLink(created.url)}>
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? "Copied" : "Copy link"}
                </button>
              </div>
            </Alert>
          </div>
        )}
      </SectionCard>

      <SectionCard
        title="Invitations"
        description="A link can be copied only when it is created. If one gets lost, revoke the invitation and invite the person again."
        flush
      >
        {invitationList.length === 0 ? (
          <div className="border-t border-slate-100">
            <EmptyState icon={Mail} title="No invitations yet">
              Invitations you create appear here with their status, so you can see who has joined and who hasn&apos;t.
            </EmptyState>
          </div>
        ) : (
          <>
            <ResponsiveTable
              label="Invitations"
              rows={invitationList}
              getKey={(i) => i.id}
              columns={invitationColumns}
              renderCard={(i) => (
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-900" title={i.email}>
                        {i.email}
                      </p>
                      <p className="text-xs text-slate-500">
                        {ROLE_LABEL[i.role]} · invited {formatDate(i.createdAt)}
                      </p>
                    </div>
                    <Badge tone={INVITATION_STATUS[i.status].tone}>{INVITATION_STATUS[i.status].label}</Badge>
                  </div>
                  {i.status === "pending" && (
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs text-slate-500">Expires {formatDate(i.expiresAt)}</span>
                      {revokeButton(i)}
                    </div>
                  )}
                </div>
              )}
            />
            {invitations.length > MAX_INVITATIONS && (
              <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
                Showing the latest {MAX_INVITATIONS} of {invitations.length} invitations.
              </p>
            )}
          </>
        )}
      </SectionCard>

      {removing && (
        <ConfirmDialog
          key={removing.userId}
          title={`Remove ${removing.email}?`}
          confirmLabel="Remove from workspace"
          tone="danger"
          onCancel={() => setRemoving(null)}
          onConfirm={async () => {
            setMembers(await api.removeMember(removing.userId));
            setRemoving(null);
          }}
        >
          <p>
            <strong>{removing.email}</strong> loses access to <strong>{orgName}</strong> immediately and is signed out of it.
          </p>
          <p>Their account is not deleted, and you can invite them again later.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
