"use client";

import { useState } from "react";
import { AlertCircle, KeyRound } from "lucide-react";
import { api } from "@/lib/api";
import { PASSWORD_MIN_LENGTH } from "@/lib/password-policy";
import { Alert, Field, Spinner } from "../ui";
import { AuthHeading } from "./AuthShell";
import { EyeToggle } from "./EyeToggle";

/**
 * Choosing a new password. When `forced` (the account only has a temporary password) this is the only page the
 * person can use: the server refuses everything else until it succeeds, so there is no way around it by editing
 * the address bar. The current (temporary) password has to be typed again.
 */
export function ChangePassword({ forced, email }: { forced: boolean; email: string }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mismatch = confirmation.length > 0 && confirmation !== next;
  const tooShort = next.length > 0 && next.length < PASSWORD_MIN_LENGTH;
  const unchanged = next.length > 0 && next === current;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await api.changePassword({ currentPassword: current, newPassword: next });
      // Full navigation so the product loads with the fresh session the server has just started.
      window.location.assign(result.redirect);
    } catch (err) {
      setError((err as Error).message);
      setCurrent("");
      setBusy(false);
    }
  }

  const type = show ? "text" : "password";
  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-4" noValidate>
      <AuthHeading title={forced ? "Choose your new password" : "Change your password"}>
        {forced ? (
          <>
            You signed in with a temporary password. Before you continue, choose a password of your own for <strong className="font-semibold text-slate-700">{email}</strong>. The temporary password stops working as soon as you do.
          </>
        ) : (
          <>
            Changing the password for <strong className="font-semibold text-slate-700">{email}</strong> signs you out of every other device.
          </>
        )}
      </AuthHeading>
      <Field label={forced ? "Temporary password" : "Current password"}>
        {(p) => <input {...p} type={type} autoComplete="current-password" className="input" value={current} onChange={(e) => setCurrent(e.target.value)} />}
      </Field>
      <Field
        label="New password"
        hint={
          // Too short is said in words and with an icon as well as in red, so it never relies on colour alone.
          <span className={tooShort ? "inline-flex items-center gap-1 font-medium text-red-700" : undefined}>
            {tooShort && <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden />}
            At least {PASSWORD_MIN_LENGTH} characters.
          </span>
        }
        error={unchanged ? "Choose a password that is different from the current one." : null}
      >
        {(p) => (
          <div className="relative">
            <input {...p} type={type} autoComplete="new-password" className="input pr-11" value={next} onChange={(e) => setNext(e.target.value)} />
            <EyeToggle shown={show} onToggle={() => setShow(!show)} showLabel="Show passwords" hideLabel="Hide passwords" />
          </div>
        )}
      </Field>
      <Field label="Confirm new password" error={mismatch ? "The passwords don't match." : null}>
        {(p) => <input {...p} type={type} autoComplete="new-password" className="input" value={confirmation} onChange={(e) => setConfirmation(e.target.value)} />}
      </Field>
      {error && <Alert>{error}</Alert>}
      <button type="submit" className="btn btn-dark w-full py-2.5" disabled={busy || !current || next.length < PASSWORD_MIN_LENGTH || next !== confirmation || unchanged}>
        {busy ? <Spinner className="h-4 w-4" /> : <KeyRound className="h-4 w-4" />} {busy ? "Saving…" : forced ? "Save and continue" : "Change password"}
      </button>
    </form>
  );
}
