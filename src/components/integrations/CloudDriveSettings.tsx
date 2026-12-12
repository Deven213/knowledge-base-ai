"use client";

import { useState } from "react";
import { ChevronDown, ExternalLink, FolderOpen, KeyRound, Link2Off, RefreshCw } from "lucide-react";
import { api } from "@/lib/api";
import { INTEGRATION_META } from "@/lib/integrations";
import { ConfirmDialog } from "../ConfirmDialog";
import { Alert, Badge, Spinner } from "../ui";
import type { IntegrationContext } from "./IntegrationPage";
import { FolderPicker } from "./parts";

const CONNECT_PATH = { google_drive: "/api/integrations/google-drive/connect", onedrive: "/api/integrations/onedrive/connect" } as const;
const ACCOUNT_LABEL = { google_drive: "Google Drive account", onedrive: "Microsoft account" } as const;
const PROVIDER = { google_drive: "Google", onedrive: "Microsoft" } as const;
const FILE_TYPES = ["PDF", "DOCX", "TXT", "MD"];

/** Connection, folder, file types, Sync Now and Disconnect for Google Drive or OneDrive (same backend). */
export function CloudDriveSettings({ integration: i, onChange, notify }: IntegrationContext) {
  const type = i.type as keyof typeof CONNECT_PATH;
  const name = INTEGRATION_META[type].name;
  const [busy, setBusy] = useState<"sync" | "folder" | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const syncing = i.status === "syncing";
  const off = !i.enabled;

  async function act<T>(action: "sync" | "folder", fn: () => Promise<T>, done?: (r: T) => void) {
    setBusy(action);
    setError(null);
    try {
      done?.(await fn());
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  // Server not configured: say exactly what is missing. Never a fake connection.
  if (i.oauth && !i.oauth.configured) {
    return (
      <Alert tone="amber">
        <p className="flex items-center gap-1.5 font-semibold">
          <KeyRound className="h-4 w-4" aria-hidden /> {name} is not configured.
        </p>
        <p className="mt-2">Missing:</p>
        <ul className="mt-1 space-y-0.5">
          {i.oauth.missingConfig.map((v) => (
            <li key={v}>
              <code className="font-mono text-xs">{v}</code>
            </li>
          ))}
        </ul>
        <p className="mt-2">
          Add them to <code className="font-mono text-xs">.env</code> and restart the server.
        </p>
        <p className="mt-2 text-xs break-all">
          Redirect URI to register: <code className="font-mono">{i.oauth.redirectUri}</code>
        </p>
      </Alert>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <p className="label">Connection</p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Badge tone={i.connected ? "green" : "slate"}>{i.connected ? "Connected" : "Not connected"}</Badge>
          {i.connected && i.accountLabel && (
            <span className="min-w-0 truncate text-sm text-slate-600" title={i.accountLabel}>
              {ACCOUNT_LABEL[type]}: {i.accountLabel}
            </span>
          )}
        </div>
      </div>

      {!i.connected ? (
        <div className="space-y-2">
          <a
            href={CONNECT_PATH[type]}
            onClick={() => setConnecting(true)}
            className={`btn btn-dark w-full sm:w-auto ${off || connecting ? "pointer-events-none opacity-60" : ""}`}
            aria-disabled={off || connecting}
          >
            {connecting ? <Spinner /> : <ExternalLink className="h-4 w-4" />}
            {connecting ? "Connecting…" : `Connect ${name}`}
          </a>
          <p className="text-xs text-slate-500">You will be sent to {PROVIDER[type]} to sign in, then brought back here to choose a folder.</p>
        </div>
      ) : (
        <>
          <div>
            <span className="label">Folder</span>
            <button
              type="button"
              className="btn btn-outline w-full justify-between"
              disabled={off || syncing || !!busy}
              aria-haspopup="dialog"
              onClick={() => setPickerOpen(true)}
            >
              <span className="flex min-w-0 items-center gap-2">
                {busy === "folder" ? <Spinner /> : <FolderOpen className="h-4 w-4 shrink-0 text-slate-400" />}
                <span className="truncate">{i.configuration.folderName ?? "Select folder"}</span>
              </span>
              <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
            </button>
            {!i.configuration.folderId && <p className="mt-1.5 text-xs text-slate-500">Choose a folder before you sync.</p>}
          </div>

          <div>
            <p className="label">File types</p>
            <div className="flex flex-wrap gap-1.5">
              {FILE_TYPES.map((t) => (
                <Badge key={t} tone="slate">
                  {t}
                </Badge>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-slate-500">Files directly in the selected folder are synced. Sync is manual.</p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              className="btn btn-dark"
              disabled={off || syncing || !!busy || !i.configuration.folderId}
              onClick={() =>
                void act("sync", () => api.syncIntegration(i.id), () => {
                  notify(`${name} sync started.`);
                  onChange();
                })
              }
            >
              {syncing || busy === "sync" ? <Spinner /> : <RefreshCw className="h-4 w-4" />}
              {syncing || busy === "sync" ? "Syncing files…" : "Sync Now"}
            </button>
            <button type="button" className="btn btn-outline" disabled={syncing || !!busy} onClick={() => setDisconnecting(true)}>
              <Link2Off className="h-4 w-4" /> Disconnect
            </button>
          </div>

          <FolderPicker
            integration={i}
            open={pickerOpen}
            onClose={() => setPickerOpen(false)}
            onSelect={(f) => {
              setPickerOpen(false);
              void act("folder", () => api.updateIntegration(i.id, { configuration: { folderId: f.id, folderName: f.name } }), (u) => onChange(u));
            }}
          />
        </>
      )}

      {error && <Alert>{error}</Alert>}

      {disconnecting && (
        <ConfirmDialog
          title={`Disconnect ${name}?`}
          confirmLabel="Disconnect"
          onCancel={() => setDisconnecting(false)}
          onConfirm={async () => {
            const updated = await api.disconnectIntegration(i.id);
            setDisconnecting(false);
            onChange(updated);
            notify(`${name} disconnected.`);
          }}
        >
          <p>Syncing stops and the stored connection to {name} is removed.</p>
          <p>Documents already imported, the selected folder and the sync history are kept. You can connect again at any time.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
