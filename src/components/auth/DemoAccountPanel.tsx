"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { copyText } from "@/lib/clipboard";

export interface DemoAccount {
  email: string;
  password: string;
}

function CopyRow({ label, value, copyLabel }: { label: string; value: string; copyLabel: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  async function copy() {
    if (!(await copyText(value))) return; // the value is selectable, so it can still be copied by hand
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div>
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="mt-1 flex items-center gap-2">
        <code className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm break-all text-slate-800 select-all">{value}</code>
        <button type="button" onClick={() => void copy()} className="btn btn-outline min-h-9 min-w-9 shrink-0 px-3" aria-label={copyLabel}>
          {copied ? <Check className="h-4 w-4 text-emerald-600" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
          <span className="hidden sm:inline">{copied ? "Copied" : "Copy"}</span>
        </button>
      </dd>
    </div>
  );
}

/**
 * "Try Demo Account": shown on the sign-in page only when the server was deliberately set up with a demo account and told to show it
 * (see demoCredentialsToShow). The values arrive as props from the server; nothing here is a built-in credential.
 * "Fill Demo Credentials" puts them in the sign-in form above (the person still presses Sign In, so the demo account goes through the same
 * password check as everyone else); the second button is the older one-step route, a plain form post handled on the server.
 */
export function DemoAccountPanel({ account, redirect, onFill }: { account: DemoAccount; redirect: string; onFill: (account: DemoAccount) => void }) {
  const [filled, setFilled] = useState(false);
  return (
    <section aria-labelledby="demo-account" className="mt-5 border-t border-slate-100 pt-4">
      <h2 id="demo-account" className="text-sm font-semibold text-slate-900">
        Try Demo Account
      </h2>
      <p className="mt-0.5 text-xs text-slate-500">A shared workspace for looking around. Please don&apos;t enter private information.</p>
      <dl className="mt-3 space-y-2.5">
        <CopyRow label="Demo Email / User ID" value={account.email} copyLabel="Copy demo email" />
        <CopyRow label="Demo Password" value={account.password} copyLabel="Copy demo password" />
      </dl>
      <button
        type="button"
        className="btn btn-outline mt-3.5 w-full py-2.5"
        onClick={() => {
          onFill(account);
          setFilled(true);
        }}
      >
        Fill Demo Credentials
      </button>
      <p role="status" className="mt-2 min-h-4 text-center text-xs text-emerald-700">
        {filled ? "Filled in above. Press Sign In to continue." : ""}
      </p>
      <form action="/api/auth/demo" method="post" className="mt-1">
        <input type="hidden" name="redirect" value={redirect} />
        <button type="submit" className="btn btn-ghost w-full">
          Or sign in as the demo account directly
        </button>
      </form>
    </section>
  );
}
