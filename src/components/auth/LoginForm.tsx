"use client";

import { useRef, useState } from "react";
import { LogIn, ShieldCheck } from "lucide-react";
import { Alert, Field, Spinner } from "../ui";
import { DemoAccountPanel, type DemoAccount } from "./DemoAccountPanel";
import { EyeToggle } from "./EyeToggle";

/**
 * Email + password sign-in. The session cookie is set by the server (httpOnly); nothing is stored in the browser.
 * An account with two-step verification gets a second screen for the code: the server answers the password step with a
 * short-lived "challenge" (no session yet), which is held only in this component's memory and sent back with the code.
 *
 * `demo` is given only when the server has deliberately switched the demo account on and asked to show it; the panel below the form can
 * then copy the details or fill them into this form. Without it nothing demo-related is rendered.
 */
export function LoginForm({ redirect, emailPlaceholder, demo = null }: { redirect: string; emailPlaceholder: string; demo?: DemoAccount | null }) {
  const submitRef = useRef<HTMLButtonElement>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState(false);

  async function submitCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/mfa/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challenge, code }),
      });
      const body = (await res.json().catch(() => ({}))) as { redirect?: string; error?: string; code?: string };
      if (!res.ok) {
        if (body.code === "mfa_challenge_expired") {
          // This sign-in is over (too long, or too many wrong codes): back to the password screen with the reason.
          setChallenge(null);
          setPassword("");
          setError(body.error ?? "This sign-in expired. Enter your email and password again.");
        } else {
          setError([401, 429, 503].includes(res.status) ? (body.error ?? "That code isn't right.") : "Sign-in is unavailable right now. Please try again.");
        }
        setCode("");
        return;
      }
      window.location.assign(body.redirect ?? "/admin");
    } catch {
      setError("Sign-in is unavailable right now. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, redirect }),
      });
      const body = (await res.json().catch(() => ({}))) as { redirect?: string; error?: string; mfaRequired?: boolean; challenge?: string };
      if (res.ok && body.mfaRequired && body.challenge) {
        setChallenge(body.challenge);
        setPassword("");
        return;
      }
      if (!res.ok) {
        // 401 wrong details, 403 the workspace is suspended, 429 too many attempts: the server's message is safe to show for these.
        setError([401, 403, 429].includes(res.status) ? (body.error ?? "Invalid email or password.") : "Sign-in is unavailable right now. Please try again.");
        setPassword("");
        return;
      }
      // Full navigation so the product loads with the new session.
      window.location.assign(body.redirect ?? "/admin");
    } catch {
      setError("Sign-in is unavailable right now. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (challenge) {
    return (
      <form onSubmit={(e) => void submitCode(e)} className="mt-6 space-y-4" noValidate>
        <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-600">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden />
          <div>
            <p className="font-medium text-slate-900">Two-step verification</p>
            <p className="mt-0.5">{recovery ? "Enter one of your recovery codes. Each one works only once." : "Enter the 6-digit code from your authenticator app."}</p>
          </div>
        </div>
        <Field label={recovery ? "Recovery code" : "Verification code"}>
          {(p) => (
            <input
              {...p}
              type="text"
              inputMode={recovery ? "text" : "numeric"}
              autoComplete="one-time-code"
              autoFocus
              required
              className="input tracking-widest"
              placeholder={recovery ? "ABCD-EFGH-JKMN" : "123456"}
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          )}
        </Field>
        {error && <Alert>{error}</Alert>}
        <button type="submit" disabled={busy || !code.trim()} className="btn btn-dark w-full py-2.5">
          {busy ? <Spinner /> : <ShieldCheck className="h-4 w-4" />}
          {busy ? "Checking…" : "Verify and sign in"}
        </button>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <button
            type="button"
            className="btn btn-ghost btn-sm -ml-2"
            onClick={() => {
              setRecovery((r) => !r);
              setCode("");
              setError(null);
            }}
          >
            {recovery ? "Use my authenticator app" : "Lost your phone? Use a recovery code"}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm -mr-2"
            onClick={() => {
              setChallenge(null);
              setCode("");
              setError(null);
              setRecovery(false);
            }}
          >
            Start over
          </button>
        </div>
      </form>
    );
  }

  function fillDemo(account: DemoAccount) {
    setEmail(account.email);
    setPassword(account.password);
    setShow(false);
    setError(null);
    setTimeout(() => submitRef.current?.focus(), 0); // after the new values are rendered (the button is disabled until then): Enter now signs in
  }

  return (
    <>
      <form onSubmit={(e) => void submit(e)} className="mt-6 space-y-4" noValidate>
        <Field label="Email">
          {(p) => <input {...p} type="email" autoComplete="username" required className="input" placeholder={emailPlaceholder} value={email} onChange={(e) => setEmail(e.target.value)} />}
        </Field>
        <Field label="Password">
          {(p) => (
            <div className="relative">
              <input {...p} type={show ? "text" : "password"} autoComplete="current-password" required className="input pr-11" placeholder="••••••••••" value={password} onChange={(e) => setPassword(e.target.value)} />
              <EyeToggle shown={show} onToggle={() => setShow((s) => !s)} />
            </div>
          )}
        </Field>
        {error && <Alert>{error}</Alert>}
        <button ref={submitRef} type="submit" disabled={busy || !email.trim() || !password} className="btn btn-dark w-full py-2.5">
          {busy ? <Spinner /> : <LogIn className="h-4 w-4" />}
          {busy ? "Signing in…" : "Sign In"}
        </button>
      </form>
      {demo && <DemoAccountPanel account={demo} redirect={redirect} onFill={fillDemo} />}
    </>
  );
}
