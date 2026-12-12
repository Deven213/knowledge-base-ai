"use client";

import { useState } from "react";
import { History } from "lucide-react";
import { api } from "@/lib/api";
import type { SyncRunDetailDTO, SyncRunSummaryDTO } from "@/lib/integrations";
import { Alert, EmptyState, Modal, SectionCard, Spinner } from "../ui";
import { ResponsiveTable, type TableColumn } from "../settings/ResponsiveTable";
import { formatDateTime, RunCounts, RunItem, RunStatusBadge } from "./parts";

/** One integration's sync runs (newest first), with a per-run details view. A table on a wide screen, cards on a phone. */
export function SyncHistory({ runs, unit }: { runs: SyncRunSummaryDTO[]; unit: string }) {
  const [detail, setDetail] = useState<SyncRunDetailDTO | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function open(run: SyncRunSummaryDTO) {
    setLoading(run.id);
    setError(null);
    try {
      setDetail(await api.syncRunDetail(run.integrationId, run.id));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(null);
    }
  }

  const detailsButton = (r: SyncRunSummaryDTO) => (
    <button
      type="button"
      className="btn btn-outline btn-sm"
      aria-label={`Details of the sync of ${formatDateTime(r.startedAt)}`}
      disabled={r.status === "running" || loading === r.id}
      onClick={() => void open(r)}
    >
      {loading === r.id ? <Spinner className="h-3.5 w-3.5" /> : null} Details
    </button>
  );

  const count = (n: number) => <span className="tabular-nums">{n}</span>;
  const columns: TableColumn<SyncRunSummaryDTO>[] = [
    { id: "started", header: "Started", className: "whitespace-nowrap font-medium text-slate-900", cell: (r) => formatDateTime(r.startedAt) },
    { id: "status", header: "Status", cell: (r) => <RunStatusBadge status={r.status} /> },
    { id: "found", header: `${unit[0]!.toUpperCase()}${unit.slice(1)} found`, className: "text-right", cell: (r) => count(r.filesFound) },
    { id: "added", header: "Added", className: "text-right", cell: (r) => count(r.filesAdded) },
    { id: "updated", header: "Updated", className: "text-right", cell: (r) => count(r.filesUpdated) },
    { id: "skipped", header: "Skipped", className: "text-right", cell: (r) => count(r.filesSkipped) },
    { id: "failed", header: "Failed", className: "text-right", cell: (r) => <span className={`tabular-nums ${r.filesFailed > 0 ? "font-medium text-red-700" : ""}`}>{r.filesFailed}</span> },
    { id: "actions", header: <span className="sr-only">Details</span>, className: "w-px text-right", cell: detailsButton },
  ];

  return (
    <SectionCard title="Sync history" description="Every run, newest first." flush>
      {error && (
        <div className="px-5 pb-3">
          <Alert>{error}</Alert>
        </div>
      )}
      {runs.length === 0 ? (
        <div className="border-t border-slate-100">
          <EmptyState icon={History} title="No syncs yet">
            Runs appear here after you click Sync Now.
          </EmptyState>
        </div>
      ) : (
        <ResponsiveTable
          label="Sync history"
          rows={runs}
          getKey={(r) => r.id}
          columns={columns}
          renderCard={(r) => (
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm font-medium text-slate-900">{formatDateTime(r.startedAt)}</p>
                <RunStatusBadge status={r.status} />
              </div>
              <div className="flex items-end justify-between gap-3">
                <p className="text-xs text-slate-600">
                  {r.filesFound} {unit} found · {r.filesAdded} added · {r.filesUpdated} updated · {r.filesSkipped} skipped
                  {r.filesFailed > 0 && <span className="font-medium text-red-700"> · {r.filesFailed} failed</span>}
                </p>
                {detailsButton(r)}
              </div>
            </div>
          )}
        />
      )}

      <Modal open={!!detail} title={detail ? `Sync — ${formatDateTime(detail.startedAt)}` : ""} onClose={() => setDetail(null)}>
        {detail && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <RunStatusBadge status={detail.status} />
              {detail.completedAt && <span className="text-xs text-slate-500">Finished {formatDateTime(detail.completedAt)}</span>}
            </div>
            <RunCounts run={detail} unit={unit} />
            {detail.errorMessage && <Alert>{detail.errorMessage}</Alert>}
            <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
              {detail.items.length === 0 && <li className="px-3 py-4 text-center text-sm text-slate-500">No items.</li>}
              {detail.items.map((item, idx) => (
                <RunItem key={idx} item={item} />
              ))}
            </ul>
          </div>
        )}
      </Modal>
    </SectionCard>
  );
}
