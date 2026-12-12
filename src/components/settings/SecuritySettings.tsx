"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Copy, Download, KeyRound, ShieldAlert, ShieldCheck } from "lucide-react";
import { api } from "@/lib/api";
import type { MfaStatusDTO } from "@/lib/types";
import { Alert, Badge, Field, SectionCard, Skeleton, Spinner } from "../ui";

type Step = "idle" | "password" | "scan" | "codes" | "newCodes" | "disable";

/** The secret in groups of four, easier to read off a screen and type into an app. */
const grouped = (secret: string) => secret.replace(/(.{4})/g, "$1 ").trim();

/**
 * A person's own two-step verification: turn it on (password, then a code from their authenticator app, then ten recovery codes
 * shown once), get new recovery codes, or turn it off (password and a code, so a borrowed session can't remove it). Everything
 * is decided by the server; this only walks the person through it.
 */
export function SecuritySettings() {
  const [status, setStatus] = useState<MfaStatusDTO | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [step, setStep] = useState<Step>("idle");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [setup, setSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setStatus(await api.mfaStatus());
      setLoadError(null);
    } catch (err) {
      setLoadError((err as Error).message);
    }
  }, []);
  // The first load sets state only in the promise callbacks (never synchronously in the effect), and ignores a late answer after unmount.
  useEffect(() => {
    let cancelled = false;
    api
      .mfaStatus()
      .then((next) => {
        if (!cancelled) setStatus(next);
      })
      .catch((err: Error) => {
        if (!cancelled) setLoadError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function reset(next: Step = "idle") {
    setStep(next);
    setPassword("");
    setCode("");
    setError(null);
    setSetup(null);
    setSaved(false);
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const startSetup = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      setSetup(await api.mfaSetup(password));
      setPassword("");
      setStep("scan");
    });
  };
  const confirmSetup = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const result = await api.mfaEnable(code);
      setRecoveryCodes(result.recoveryCodes);
      setCode("");
      setSetup(null);
      setStep("codes");
      setNotice("Two-step verification is on. Your other devices were signed out.");
      await refresh();
    });
  };
  const newCodes = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const result = await api.mfaNewRecoveryCodes({ currentPassword: password, code });
      setRecoveryCodes(result.recoveryCodes);
      setPassword("");
      setCode("");
      setStep("codes");
      setNotice("Your old recovery codes no longer work.");
      await refresh();
    });
  };
  const disable = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await api.mfaDisable({ currentPassword: password, code });
      reset();
      setNotice("Two-step verification is off.");
      await refresh();
    });
  };

  const download = () => {
    const blob = new Blob([`Recovery codes\n\nEach code works once. Keep them somewhere safe and private.\n\n${recoveryCodes.join("\n")}\n`], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "recovery-codes.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loadError) return <Alert>{loadError}</Alert>;
  if (!status) {
    return (
      <div aria-busy="true" className="space-y-6">
        <span className="sr-only">Loading your security settings…</span>
        {[0, 1].map((i) => (
          <div key={i} className="card space-y-3 p-5">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-3.5 w-full max-w-xl" />
            <Skeleton className="h-9 w-56" />
          </div>
        ))}
      </div>
    );
  }

  /** Password (and, once it is on, a code) asked before turning it off or making new recovery codes. */
  const confirmationForm = (
    <form onSubmit={step === "newCodes" ? newCodes : disable} className="max-w-sm space-y-4">
      <p className="text-sm text-slate-600">
        {step === "newCodes" ? "Making new codes cancels all the old ones." : "Turning it off makes your account depend on your password alone, and signs your other devices out."}
      </p>
      <Field label="Your current password">
        {(p) => <input type="password" autoComplete="current-password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} {...p} />}
      </Field>
      <Field label="Code from your app (or a recovery code)">
        {(p) => <input autoComplete="one-time-code" className="input tracking-widest" value={code} onChange={(e) => setCode(e.target.value)} {...p} />}
      </Field>
      {error && <Alert>{error}</Alert>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-dark" disabled={busy || !password || !code.trim()}>
          {busy ? <Spinner /> : null} {step === "newCodes" ? "Make new codes" : "Turn off"}
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => reset()}>
          Cancel
        </button>
      </div>
    </form>
  );

  return (
    <div className="space-y-6">
      <SectionCard
        title="Two-step verification"
        description="After your password, sign-in asks for a 6-digit code from an authenticator app on your phone (Google Authenticator, Microsoft Authenticator, Authy, 1Password and others). A stolen or guessed password alone then can't open your account."
        actions={<Badge tone={status.enabled ? "green" : "slate"}>{status.enabled ? "On" : "Off"}</Badge>}
      >
        <div className="space-y-4">
          {notice && <Alert tone="green">{notice}</Alert>}

          {!status.available && step === "idle" && (
            <Alert tone="amber">Two-step verification isn&apos;t available for this account on this server yet. Ask your administrator to set it up.</Alert>
          )}

          {step === "idle" && status.available && !status.enabled && (
            <button
              type="button"
              className="btn btn-dark"
              onClick={() => {
                setNotice(null);
                reset("password");
              }}
            >
              <ShieldCheck className="h-4 w-4" /> Turn on two-step verification
            </button>
          )}

          {step === "password" && (
            <form onSubmit={startSetup} className="max-w-sm space-y-4">
              <Field label="Your current password" hint="We ask again so that nobody else at your computer can set this up for you.">
                {(p) => <input type="password" autoComplete="current-password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus {...p} />}
              </Field>
              {error && <Alert>{error}</Alert>}
              <div className="flex flex-wrap gap-2">
                <button type="submit" className="btn btn-dark" disabled={busy || !password}>
                  {busy ? <Spinner /> : null} Continue
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => reset()}>
                  Cancel
                </button>
              </div>
            </form>
          )}

          {step === "scan" && setup && (
            <form onSubmit={confirmSetup} className="max-w-lg space-y-4">
              <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600">
                <li>Open your authenticator app and add an account (&quot;Enter a setup key&quot;).</li>
                <li>Type this key. Account name: your email. Type: time-based.</li>
                <li>Enter the 6-digit code the app shows.</li>
              </ol>
              <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 py-2 pr-2 pl-3.5">
                <code className="flex-1 font-mono text-sm tracking-wider break-all text-slate-900" data-testid="mfa-secret">
                  {grouped(setup.secret)}
                </code>
                <button type="button" className="btn btn-ghost p-2" onClick={() => void navigator.clipboard?.writeText(setup.secret)} aria-label="Copy the setup key">
                  <Copy className="h-4 w-4" />
                </button>
              </div>
              <p className="text-xs text-slate-500">
                Already on your phone?{" "}
                <a className="font-medium text-brand-700 hover:underline" href={setup.otpauthUri}>
                  Open in your authenticator app
                </a>
                . Keep this key private: it is the same as having your phone.
              </p>
              <Field label="6-digit code">
                {(p) => <input inputMode="numeric" autoComplete="one-time-code" className="input max-w-48 tracking-widest" placeholder="123456" value={code} onChange={(e) => setCode(e.target.value)} {...p} />}
              </Field>
              {error && <Alert>{error}</Alert>}
              <div className="flex flex-wrap gap-2">
                <button type="submit" className="btn btn-dark" disabled={busy || !code.trim()}>
                  {busy ? <Spinner /> : null} Turn on
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => reset()}>
                  Cancel
                </button>
              </div>
            </form>
          )}

          {step === "codes" && (
            <div className="max-w-lg space-y-4">
              <Alert tone="amber">
                <strong>Save these recovery codes now.</strong> They are shown only once. If you lose your phone, each code lets you sign in one time.
              </Alert>
              <ul className="grid grid-cols-1 gap-x-6 gap-y-2 rounded-lg border border-slate-200 bg-slate-50 p-4 font-mono text-sm text-slate-900 min-[420px]:grid-cols-2" data-testid="recovery-codes">
                {recoveryCodes.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn btn-outline" onClick={() => void navigator.clipboard?.writeText(recoveryCodes.join("\n"))}>
                  <Copy className="h-4 w-4" /> Copy
                </button>
                <button type="button" className="btn btn-outline" onClick={download}>
                  <Download className="h-4 w-4" /> Download
                </button>
              </div>
              <label className="flex items-start gap-2 text-sm text-slate-700">
                <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-600" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I have saved my recovery codes somewhere safe.
              </label>
              <button
                type="button"
                className="btn btn-dark"
                disabled={!saved}
                onClick={() => {
                  setRecoveryCodes([]);
                  reset();
                }}
              >
                Done
              </button>
            </div>
          )}

          {status.enabled && (step === "idle" || step === "newCodes" || step === "disable") && (
            <div className="space-y-4">
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600">
                <span>
                  Recovery codes left: <strong className="tabular-nums">{status.recoveryCodesRemaining}</strong>
                </span>
                {status.recoveryCodesRemaining <= 3 && (
                  <span className="inline-flex items-center gap-1 text-amber-700">
                    <ShieldAlert className="h-4 w-4" /> Running low: make a new set.
                  </span>
                )}
              </p>
              {step === "idle" && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => {
                      setNotice(null);
                      reset("newCodes");
                    }}
                  >
                    <KeyRound className="h-4 w-4" /> New recovery codes
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline text-red-700"
                    onClick={() => {
                      setNotice(null);
                      reset("disable");
                    }}
                  >
                    Turn off
                  </button>
                </div>
              )}
              {(step === "newCodes" || step === "disable") && confirmationForm}
            </div>
          )}
        </div>
      </SectionCard>

      <SectionCard
        title="Password"
        description="Use at least 12 characters; a few unrelated words is easy to remember and hard to guess. Changing it signs you out of every other device."
        actions={
          <Link href="/change-password" className="btn btn-outline">
            Change password
          </Link>
        }
      >
        <p className="text-sm text-slate-500">You will be asked for your current password first.</p>
      </SectionCard>
    </div>
  );
}
