"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, Mic, Plus, RotateCcw, ShieldCheck } from "lucide-react";
import { Alert, Badge, EmptyState, formatDate, PageHeader, SectionCard, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { ConsultationsOverviewDTO } from "@/lib/consultations";
import { NewConsultationDialog } from "./NewConsultationDialog";
import { STATUS_LABEL, STATUS_TONE } from "./status";

/** The doctor's own consultations, newest first. Nobody else's are ever shown here: the server only returns the signed-in doctor's. */
export function ConsultationsPage() {
  const router = useRouter();
  const [data, setData] = useState<ConsultationsOverviewDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api.consultations());
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading on mount
    void load();
  }, [load]);

  return (
    <>
      <PageHeader
        title="Consultations"
        subtitle="Record a visit, review the AI's draft of the clinical note, and approve it"
        actions={
          <button type="button" className="btn btn-dark" onClick={() => setCreating(true)} disabled={!data}>
            <Plus className="h-4 w-4" aria-hidden /> New consultation
          </button>
        }
      />
      <div className="space-y-4">
        <p className="flex items-start gap-2 text-sm text-slate-600">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
          <span>Only you can open your consultations. Recordings, transcripts and notes are stored encrypted, and each time you open or play one it is recorded in the audit log.</span>
        </p>

        {error && (
          <div className="space-y-3">
            <Alert>{error}</Alert>
            <button type="button" className="btn btn-outline" onClick={() => void load()}>
              <RotateCcw className="h-4 w-4" aria-hidden /> Try again
            </button>
          </div>
        )}

        {!data && !error && (
          // The shape of the list that is coming (a name and a date on the left, a status on the right), so nothing jumps when it arrives.
          <SectionCard flush>
            <div role="status" aria-busy="true">
              <span className="sr-only">Loading your consultations…</span>
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="flex items-center gap-3 border-b border-slate-100 px-5 py-3.5 last:border-b-0">
                  <div className="min-w-0 flex-1 space-y-2">
                    <Skeleton className="h-4 w-2/5" />
                    <Skeleton className="h-3 w-1/4" />
                  </div>
                  <Skeleton className="h-5 w-24 rounded-full" />
                </div>
              ))}
            </div>
          </SectionCard>
        )}

        {data && data.consultations.length === 0 && (
          <SectionCard flush>
            <EmptyState icon={Mic} title="No consultations yet">
              Start one when the patient is with you. You will confirm their consent first, then record.
            </EmptyState>
          </SectionCard>
        )}

        {data && data.consultations.length > 0 && (
          <SectionCard flush>
            <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl">
              {data.consultations.map((c) => (
                <li key={c.id}>
                  <Link
                    href={`/admin/consultations/${c.id}`}
                    // On a phone the status sits under the date, so the patient's label gets the whole width; from "sm" up it is one row.
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-4 py-3 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-500 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:px-5"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-900" title={c.patientLabel}>
                        {c.patientLabel}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">{formatDate(c.createdAt, true)}</p>
                    </div>
                    <span className="col-start-1 row-start-2 justify-self-start sm:col-start-2 sm:row-start-1">
                      <Badge tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status]}</Badge>
                    </span>
                    <ChevronRight className="col-start-2 row-span-2 row-start-1 h-4 w-4 shrink-0 text-slate-400 sm:col-start-3 sm:row-span-1" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </SectionCard>
        )}
      </div>

      {creating && (
        <NewConsultationDialog
          onClose={() => setCreating(false)}
          onCreated={(c) => {
            setCreating(false);
            router.push(`/admin/consultations/${c.id}`);
          }}
        />
      )}
    </>
  );
}
