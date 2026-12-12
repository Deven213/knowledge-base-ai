"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, RefreshCw } from "lucide-react";
import { Alert, Badge, Field, PageHeader, SectionCard, Skeleton, Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import type { AISettingsDTO, ProviderId, ProviderStatusDTO } from "@/lib/types";

// OpenAI and Anthropic Claude are not offered on this page (Gemini is the provider in use). Only the page hides them: the server
// still knows all three, so nothing that is saved or configured elsewhere is touched.
const HIDDEN_PROVIDERS: readonly ProviderId[] = ["openai", "anthropic"];

const DESCRIPTIONS: Record<ProviderId, string> = {
  openai: "OpenAI GPT models via the OpenAI API.",
  anthropic: "Anthropic Claude models via the Anthropic API.",
  gemini: "Google Gemini models via the Gemini API.",
};

const ReadyBadge = ({ ready }: { ready: boolean }) => (ready ? <Badge tone="green">Ready</Badge> : <Badge tone="amber">Needs setup</Badge>);

function ProviderCard({ status, active, onSaved }: { status: ProviderStatusDTO; active: boolean; onSaved: (s: AISettingsDTO) => void }) {
  const [model, setModel] = useState(status.model.source === "ui" ? (status.model.value ?? "") : "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(value: string | null) {
    setBusy(true);
    setMessage(null);
    try {
      onSaved(await api.updateAISettings({ models: { [status.provider]: value } }));
      setMessage({ ok: true, text: value ? "Model saved." : "Override cleared. Using .env value." });
      if (!value) setModel("");
    } catch (err) {
      setMessage({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <SectionCard
      title={status.label}
      description={DESCRIPTIONS[status.provider]}
      actions={
        <>
          {active && <Badge tone="blue">In use</Badge>}
          <ReadyBadge ready={status.ready} />
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-lg bg-slate-50 px-3.5 py-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
            <span className="font-medium text-slate-700">API key</span>
            {status.key.configured ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> <span className="font-mono">••••{status.key.last4 ?? ""}</span> · from .env
              </span>
            ) : (
              <Badge tone="amber">Missing</Badge>
            )}
          </div>
          {!status.key.configured && (
            <p className="mt-2 text-xs text-slate-500">
              Add <code className="rounded bg-white px-1 py-0.5 font-mono text-slate-700">{status.key.envVar}=…</code> to the <code className="font-mono">.env</code> file and restart the server.
            </p>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save(model.trim() || null);
          }}
          className="space-y-2"
        >
          <Field
            label="Model ID"
            hint={
              status.model.value ? (
                <>
                  Using <span className="font-mono text-slate-700">{status.model.value}</span> {status.model.source === "ui" ? "(set here, overrides .env)" : `(from ${status.model.envVar})`}
                </>
              ) : (
                "No model set. Answers need a model ID."
              )
            }
          >
            {(p) => (
              <div className="flex gap-2">
                <input
                  className="input font-mono"
                  spellCheck={false}
                  placeholder={status.model.envValue ?? `Set ${status.model.envVar} or enter here`}
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  {...p}
                />
                <button type="submit" className="btn btn-outline shrink-0" disabled={busy}>
                  {busy ? <Spinner /> : model.trim() ? "Save" : "Clear"}
                </button>
              </div>
            )}
          </Field>
          {message && (
            <p role={message.ok ? "status" : "alert"} className={`text-xs ${message.ok ? "text-emerald-700" : "text-red-700"}`}>
              {message.text}
            </p>
          )}
        </form>
      </div>
    </SectionCard>
  );
}

export default function AIModelSettingsPage() {
  const [settings, setSettings] = useState<AISettingsDTO | null>(null);
  const [selected, setSelected] = useState<ProviderId | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(
    () =>
      api
        .getAISettings()
        .then((s) => {
          setSettings(s);
          setSelected(s.activeProvider);
          setError(null);
        })
        .catch((err: Error) => setError(err.message)),
    [],
  );

  useEffect(() => {
    void load();
  }, [load]);

  async function updateActive() {
    if (!selected) return;
    setSaving(true);
    setNotice(null);
    try {
      const s = await api.updateAISettings({ activeProvider: selected });
      setSettings(s);
      setNotice(`Chat now uses ${s.providers.find((p) => p.provider === s.activeProvider)?.label}.`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const active = settings?.providers.find((p) => p.provider === settings.activeProvider);
  const chosen = settings?.providers.find((p) => p.provider === selected);
  const offered = settings?.providers.filter((p) => !HIDDEN_PROVIDERS.includes(p.provider)) ?? [];

  return (
    <>
      <PageHeader
        title="AI Model Settings"
        subtitle="Choose which AI provider answers questions, and configure models"
        actions={
          <button type="button" className="btn btn-outline" onClick={() => void load()}>
            <RefreshCw className="h-4 w-4" /> Refresh
          </button>
        }
      />

      {error && (
        <div className="mb-6">
          <Alert>{error}</Alert>
        </div>
      )}

      {!settings ? (
        !error && (
          <div aria-busy="true" className="space-y-6">
            <span className="sr-only">Loading the AI settings…</span>
            {[0, 1].map((i) => (
              <div key={i} className="card space-y-3 p-5">
                <Skeleton className="h-4 w-44" />
                <Skeleton className="h-3.5 w-72 max-w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            ))}
          </div>
        )
      ) : (
        <div className="space-y-6">
          <SectionCard title="Current AI model" description="The provider used for every chat answer.">
            <dl className="grid gap-4 rounded-lg bg-slate-50 p-4 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-xs font-medium text-slate-500">Provider</dt>
                <dd className="mt-1 font-medium text-slate-900">{active?.label}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs font-medium text-slate-500">Model</dt>
                <dd className="mt-1 truncate font-mono text-slate-900" title={active?.model.value ?? undefined}>
                  {active?.model.value ?? "not set"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Status</dt>
                <dd className="mt-1">{active?.ready ? <Badge tone="green">Active · Ready</Badge> : <Badge tone="amber">Active · Needs setup</Badge>}</dd>
              </div>
            </dl>

            <fieldset className="mt-5">
              <legend className="label">Select provider</legend>
              <div className={`grid gap-2 ${offered.length > 1 ? "sm:grid-cols-3" : "max-w-md"}`}>
                {offered.map((p) => (
                  <label
                    key={p.provider}
                    className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3.5 py-3 transition-colors focus-within:ring-2 focus-within:ring-brand-500/30 ${
                      selected === p.provider ? "border-brand-500 bg-brand-50" : "border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <input type="radio" name="provider" className="h-4 w-4 accent-brand-600" checked={selected === p.provider} onChange={() => setSelected(p.provider)} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-slate-900">{p.label}</span>
                      <span className="block truncate font-mono text-xs text-slate-500">{p.model.value ?? "no model"}</span>
                    </span>
                    <ReadyBadge ready={p.ready} />
                  </label>
                ))}
              </div>
            </fieldset>

            {chosen && !chosen.ready && (
              <div className="mt-4">
                <Alert tone="amber">
                  {chosen.label} isn&apos;t ready yet: {!chosen.key.configured && `add ${chosen.key.envVar} to .env`}
                  {!chosen.key.configured && !chosen.model.value && " and "}
                  {!chosen.model.value && "set a model ID below"}.
                </Alert>
              </div>
            )}

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button type="button" className="btn btn-dark w-full sm:w-auto" disabled={saving || selected === settings.activeProvider} onClick={() => void updateActive()}>
                {saving && <Spinner />}
                Update AI Model
              </button>
              {notice && (
                <p role="status" className="inline-flex items-center gap-1.5 text-sm text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" aria-hidden /> {notice}
                </p>
              )}
            </div>
          </SectionCard>

          <section aria-labelledby="provider-config">
            <h2 id="provider-config" className="mb-3 text-[15px] font-semibold text-slate-900">
              Provider configuration
            </h2>
            <div className={`grid gap-4 ${offered.length > 1 ? "md:grid-cols-2 lg:grid-cols-3" : "max-w-xl"}`}>
              {offered.map((p) => (
                <ProviderCard key={p.provider} status={p} active={p.provider === settings.activeProvider} onSaved={setSettings} />
              ))}
            </div>
            <p className="mt-4 text-xs text-slate-500">
              API keys are read only from the server&apos;s <code className="font-mono">.env</code> file. They are never stored in the database or sent to the browser; only the last four characters are shown.
            </p>
          </section>
        </div>
      )}
    </>
  );
}
