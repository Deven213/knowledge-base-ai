"use client";

import { useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { INTEGRATION_META, INTEGRATIONS_HREF, type IntegrationDTO, type IntegrationType } from "@/lib/integrations";
import { Alert, PageHeader, SectionCard, Skeleton, Switch } from "../ui";
import { formatDateTime, INTEGRATION_UI, IntegrationStatusBadge, LastSyncCard } from "./parts";
import { SyncHistory } from "./SyncHistory";
import { useIntegration } from "./useIntegration";

export interface IntegrationContext {
  integration: IntegrationDTO;
  /** Pass the updated integration from an API call, or nothing to reload from the server. */
  onChange: (updated?: IntegrationDTO) => void;
  notify: (text: string, ok?: boolean) => void;
}

/** The shape of the page while it loads: a status card, a settings card and the history. */
function IntegrationSkeleton() {
  return (
    <div aria-busy="true" className="space-y-6">
      <span className="sr-only">Loading…</span>
      {[0, 1, 2].map((i) => (
        <div key={i} className="card space-y-3 p-5">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-3.5 w-full max-w-md" />
          <Skeleton className="h-9 w-40" />
        </div>
      ))}
    </div>
  );
}

/**
 * Shared page layout for one integration: header (Back → Integrations), status + on/off switch,
 * the integration's own settings, its last sync and its own sync history.
 */
export function IntegrationPage({ type, children }: { type: IntegrationType; children: (ctx: IntegrationContext) => ReactNode }) {
  const meta = INTEGRATION_META[type];
  const ui = INTEGRATION_UI[type];
  const { integration, runs, error, reload, setIntegration } = useIntegration(type);
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);
  const [toggling, setToggling] = useState(false);
  const [toggleError, setToggleError] = useState<string | null>(null);

  // Result of an OAuth redirect back to this page (?connected=… or ?error=…), then clean the URL.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const connected = params.get("connected");
    const oauthError = params.get("error");
    if (!connected && !oauthError) return;
    queueMicrotask(() => setNotice(oauthError ? { text: oauthError, ok: false } : { text: `${meta.name} connected. Select a folder to sync.`, ok: true }));
    window.history.replaceState(null, "", window.location.pathname);
  }, [meta.name]);

  const ctx: IntegrationContext | null = integration && {
    integration,
    onChange: (updated) => (updated ? setIntegration(updated) : void reload()),
    notify: (text, ok = true) => setNotice({ text, ok }),
  };

  async function toggle(i: IntegrationDTO) {
    setToggling(true);
    setToggleError(null);
    try {
      const updated = await api.updateIntegration(i.id, { enabled: !i.enabled });
      setIntegration(updated);
      setNotice({ text: `${meta.name} turned ${updated.enabled ? "on" : "off"}.`, ok: true });
    } catch (err) {
      setToggleError((err as Error).message);
    } finally {
      setToggling(false);
    }
  }

  return (
    <div className="max-w-4xl">
      <PageHeader back={INTEGRATIONS_HREF} title={meta.name} subtitle={meta.description} />

      <div className="space-y-6">
        {notice && <Alert tone={notice.ok ? "green" : "red"}>{notice.text}</Alert>}
        {error && <Alert>{error}</Alert>}

        {!integration || !ctx ? (
          !error && <IntegrationSkeleton />
        ) : (
          <>
            <SectionCard
              title="Status"
              actions={
                <div className="flex items-center gap-2.5">
                  <span className="text-sm font-medium text-slate-600" aria-hidden>
                    {integration.enabled ? "On" : "Off"}
                  </span>
                  <Switch
                    checked={integration.enabled}
                    disabled={integration.status === "syncing"}
                    busy={toggling}
                    label={`${integration.enabled ? "Turn off" : "Turn on"} ${meta.name}`}
                    onChange={() => void toggle(integration)}
                  />
                </div>
              }
            >
              <dl className="grid gap-4 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-xs font-medium text-slate-500">State</dt>
                  <dd className="mt-1">
                    <IntegrationStatusBadge integration={integration} />
                  </dd>
                </div>
                {integration.accountLabel && (
                  <div className="min-w-0">
                    <dt className="text-xs font-medium text-slate-500">Account</dt>
                    <dd className="mt-1 truncate text-slate-900" title={integration.accountLabel}>
                      {integration.accountLabel}
                    </dd>
                  </div>
                )}
                <div>
                  <dt className="text-xs font-medium text-slate-500">Last sync</dt>
                  <dd className="mt-1 text-slate-900">{formatDateTime(integration.lastSyncAt)}</dd>
                </div>
              </dl>
              {integration.status === "error" && integration.lastError && (
                <div className="mt-4">
                  <Alert>{integration.lastError}</Alert>
                </div>
              )}
              {!integration.enabled && (
                <p className="mt-4 text-sm text-slate-500">
                  {meta.name} is off. Its settings, connection, imported documents and sync history are kept; syncing is blocked until you turn it on.
                </p>
              )}
              {toggleError && (
                <div className="mt-4">
                  <Alert>{toggleError}</Alert>
                </div>
              )}
            </SectionCard>

            <div className={integration.enabled ? "" : "opacity-60"} inert={!integration.enabled}>
              <SectionCard title="Settings" description={ui.unit === "pages" ? "Which website to read and how far to follow its links." : "Connect your account and choose the folder to sync."}>
                {children(ctx)}
              </SectionCard>
            </div>

            <LastSyncCard run={integration.lastRun} unit={ui.unit} />
            <SyncHistory runs={runs} unit={ui.unit} />
          </>
        )}
      </div>
    </div>
  );
}
