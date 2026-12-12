"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { UserCheck } from "lucide-react";
import { api } from "@/lib/api";
import { PASSWORD_MIN_LENGTH } from "@/lib/password-policy";
import { Alert, Field, Skeleton, Spinner } from "../ui";
import { AuthHeading } from "./AuthShell";
import { EyeToggle } from "./EyeToggle";

interface Invitation {
  organization: string;
  email: string;
  role: string;
  hasAccount: boolean;
}

const ROLE_LABEL: Record<string, string> = { owner: "the workspace's Customer Admin (owner)", admin: "an administrator", member: "a member", doctor: "a doctor", viewer: "a viewer" };

/**
 * Accepting an invitation link. Someone without an account chooses a password and joins; someone who already
 * has an account must be signed in as the invited address. The server decides everything: the link is
 * single-use, tied to one email address, and expires.
 */
export function AcceptInvite({ token }: { token: string }) {
  const [invitation, setInvitation] = useState<Invitation | null | undefined>(undefined);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .peekInvitation(token)
      .then((i) => !cancelled && setInvitation(i))
      .catch(() => !cancelled && setInvitation(null));
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function join(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await api.acceptInvitation({ token, ...(invitation?.hasAccount ? {} : { password, name }) });
      window.location.assign(result.redirect); // full navigation so the product loads with the new session
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  if (invitation === undefined) {
    // The shape of the card that is coming (a title, a line, two fields, a button), so nothing jumps when the invitation arrives.
    return (
      <div role="status" aria-busy="true">
        <span className="sr-only">Checking your invitation…</span>
        <Skeleton className="h-7 w-3/4" />
        <Skeleton className="mt-3 h-4 w-full" />
        <Skeleton className="mt-6 h-9 w-full" />
        <Skeleton className="mt-4 h-9 w-full" />
        <Skeleton className="mt-5 h-9 w-full" />
      </div>
    );
  }

  if (invitation === null) {
    return (
      <div>
        <AuthHeading title="This link isn't valid">The invitation may have expired, been withdrawn, or already been used. Ask the person who invited you for a new link.</AuthHeading>
        <Link href="/login" className="btn btn-outline mt-5">
          Go to sign in
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={(e) => void join(e)} className="space-y-4">
      <AuthHeading title={`Join ${invitation.organization}`}>
        You&apos;ve been invited as {ROLE_LABEL[invitation.role] ?? invitation.role} using <strong className="font-semibold text-slate-700">{invitation.email}</strong>.
      </AuthHeading>

      {invitation.hasAccount ? (
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-600">
          This email already has an account. <Link href="/login" className="font-medium text-brand-700 underline-offset-2 hover:underline">Sign in</Link> with it, then open this link again and press Join.
        </p>
      ) : (
        <>
          <Field label="Your name (optional)">
            {(p) => <input {...p} className="input" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />}
          </Field>
          <Field label="Choose a password" hint={`At least ${PASSWORD_MIN_LENGTH} characters.`}>
            {(p) => (
              <div className="relative">
                <input {...p} type={show ? "text" : "password"} autoComplete="new-password" required minLength={PASSWORD_MIN_LENGTH} className="input pr-11" value={password} onChange={(e) => setPassword(e.target.value)} />
                <EyeToggle shown={show} onToggle={() => setShow(!show)} />
              </div>
            )}
          </Field>
        </>
      )}

      {error && <Alert>{error}</Alert>}
      <button type="submit" className="btn btn-dark w-full py-2.5" disabled={busy || (!invitation.hasAccount && password.length < PASSWORD_MIN_LENGTH)}>
        {busy ? <Spinner className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />} {invitation.hasAccount ? "Join" : "Create my account and join"}
      </button>
    </form>
  );
}
