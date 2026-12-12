"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, FileText, Plus, Search } from "lucide-react";
import { ClearFailedButton } from "@/components/admin/ClearFailedButton";
import { UploadDialog } from "@/components/admin/UploadDialog";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useSession } from "@/components/dashboard/useSession";
import { DocumentDetails } from "@/components/documents/DocumentDetails";
import { DocumentCards, DocumentTable } from "@/components/documents/DocumentList";
import { DocumentsSkeleton } from "@/components/documents/DocumentsSkeleton";
import {
  countStates,
  filterDocuments,
  PAGE_SIZE,
  parseStatusParam,
  SORT_OPTIONS,
  sortDocuments,
  type SortKey,
  type StatusFilter,
} from "@/components/documents/model";
import { Pagination } from "@/components/documents/Pagination";
import { StatusSummary } from "@/components/documents/StatusSummary";
import { useIsDesktop } from "@/components/documents/useIsDesktop";
import { useFeatures } from "@/components/features/FeatureProvider";
import { Alert, EmptyState, PageHeader, Toast } from "@/components/ui";
import { api } from "@/lib/api";
import type { ClearFailedDocumentsDTO, DocumentDTO } from "@/lib/types";

type Pending = { kind: "one"; doc: DocumentDTO } | { kind: "many"; docs: DocumentDTO[] };

export default function DocumentsPage() {
  const router = useRouter();
  const params = useSearchParams();
  const features = useFeatures();
  const { can } = useSession();
  const desktop = useIsDesktop();

  const [documents, setDocuments] = useState<DocumentDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("newest");
  const [page, setPage] = useState(1);
  const statusParam = params.get("status");
  const [filter, setFilter] = useState<StatusFilter>(() => parseStatusParam(statusParam));
  // A link to /admin/documents?status=failed while this page is already open changes the filter too.
  const [seenStatusParam, setSeenStatusParam] = useState(statusParam);
  if (seenStatusParam !== statusParam) {
    setSeenStatusParam(statusParam);
    setFilter(parseStatusParam(statusParam));
    setPage(1);
  }
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [detailsId, setDetailsId] = useState<string | null>(() => params.get("doc"));
  const [pending, setPending] = useState<Pending | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "red" | "amber"; text: string; lines: string[] } | null>(null);

  const canUpload = can("documents:write");
  const canDelete = can("documents:delete");
  const canChat = features.chat && can("chat");

  const refresh = useCallback(
    () =>
      api
        .listDocuments()
        .then((docs) => {
          setDocuments(docs);
          setError(null);
        })
        .catch((err: Error) => setError(err.message)),
    [],
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const counts = useMemo(() => countStates(documents ?? []), [documents]);
  const visible = useMemo(() => sortDocuments(filterDocuments(documents ?? [], query, filter), sort), [documents, query, filter, sort]);
  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageDocs = useMemo(() => visible.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE), [visible, currentPage]);
  // Only rows on the page being looked at can be selected, so "Delete selected" never reaches a document that is out of sight.
  const selectedDocs = pageDocs.filter((d) => selected.has(d.id));
  const details = detailsId ? (documents?.find((d) => d.id === detailsId) ?? null) : null;
  const narrowed = query.trim() !== "" || filter !== "all";

  /** Changing what is listed starts again at page 1 with nothing selected. */
  function changeView(change: () => void) {
    change();
    setPage(1);
    setSelected(new Set());
  }

  function goToPage(next: number) {
    setPage(next);
    setSelected(new Set());
  }

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  function toggleAll(checked: boolean) {
    setSelected(checked ? new Set(pageDocs.map((d) => d.id)) : new Set());
  }

  function forget(ids: string[]) {
    const gone = new Set(ids);
    setDocuments((current) => current && current.filter((d) => !gone.has(d.id)));
    setSelected((current) => new Set([...current].filter((id) => !gone.has(id))));
    setDetailsId((current) => (current && gone.has(current) ? null : current));
  }

  async function runDelete(target: Pending) {
    if (target.kind === "one") {
      await api.deleteDocument(target.doc.id); // a failure is shown inside the confirmation, which stays open
      forget([target.doc.id]);
      setPending(null);
      setToast(`Deleted “${target.doc.filename}”.`);
      void refresh();
      return;
    }
    const deleted: string[] = [];
    const failures: { doc: DocumentDTO; message: string }[] = [];
    setProgress({ done: 0, total: target.docs.length });
    for (const doc of target.docs) {
      try {
        await api.deleteDocument(doc.id);
        deleted.push(doc.id);
      } catch (err) {
        failures.push({ doc, message: (err as Error).message });
      }
      setProgress({ done: deleted.length + failures.length, total: target.docs.length });
    }
    setProgress(null);
    if (deleted.length === 0) {
      throw new Error(`None of the ${target.docs.length} documents could be deleted. ${failures[0]?.message ?? ""}`.trim());
    }
    forget(deleted);
    setPending(null);
    if (failures.length === 0) {
      setToast(`Deleted ${deleted.length} document${deleted.length === 1 ? "" : "s"}.`);
    } else {
      setNotice({
        tone: "amber",
        text: `Deleted ${deleted.length} of ${target.docs.length} documents. ${failures.length} could not be deleted and ${failures.length === 1 ? "is" : "are"} still selected:`,
        lines: failures.map((f) => `${f.doc.filename}: ${f.message}`),
      });
    }
    void refresh();
  }

  function handleCleared(result: ClearFailedDocumentsDTO) {
    forget(result.deletedIds);
    void refresh(); // re-sync with the server (it may have changed while the request ran)
  }

  // Counted over every document, not just the visible ones: the button clears all failed documents
  // whatever the search box or status filter currently shows.
  const failedCount = counts.failed;

  const listProps = {
    documents: pageDocs,
    selected,
    selectable: canDelete,
    canDelete,
    canChat,
    onToggle: toggle,
    onToggleAll: toggleAll,
    onOpen: (doc: DocumentDTO) => setDetailsId(doc.id),
    onDelete: (doc: DocumentDTO) => setPending({ kind: "one", doc }),
    onChat: (href: string) => router.push(href),
  };

  return (
    <>
      <PageHeader
        title="Documents"
        subtitle="The files your AI answers from"
        actions={
          canUpload && (
            <button type="button" className="btn btn-dark" onClick={() => setUploadOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden /> Upload files
            </button>
          )
        }
      />

      {error && documents !== null && (
        <div className="mb-4">
          <Alert>{error}</Alert>
        </div>
      )}

      {notice && (
        <div className="mb-4">
          <Alert tone={notice.tone}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p>{notice.text}</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5">
                  {notice.lines.map((line) => (
                    <li key={line} className="break-words">
                      {line}
                    </li>
                  ))}
                </ul>
              </div>
              <button type="button" className="btn btn-ghost btn-sm shrink-0" onClick={() => setNotice(null)}>
                Dismiss
              </button>
            </div>
          </Alert>
        </div>
      )}

      <section className="card">
        {documents === null ? (
          error ? (
            <EmptyState icon={AlertTriangle} title="Couldn't load your documents">
              <p>{error}</p>
              <button
                type="button"
                className="btn btn-outline mt-3"
                onClick={() => {
                  setError(null);
                  void refresh();
                }}
              >
                Try again
              </button>
            </EmptyState>
          ) : (
            <DocumentsSkeleton desktop={desktop} />
          )
        ) : (
          <>
            <StatusSummary counts={counts} filter={filter} onFilter={(next) => changeView(() => setFilter(next))} />

            {documents.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-5 py-3">
                <label className="relative w-full sm:w-64">
                  <span className="sr-only">Search files</span>
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
                  <input className="input pl-9" placeholder="Search files..." value={query} onChange={(e) => changeView(() => setQuery(e.target.value))} />
                </label>
                <label className="w-full sm:w-auto">
                  <span className="sr-only">Sort documents by</span>
                  <select className="input sm:w-auto" value={sort} onChange={(e) => changeView(() => setSort(e.target.value as SortKey))}>
                    {SORT_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="sm:ml-auto">
                  <ClearFailedButton failedCount={failedCount} onCleared={handleCleared} />
                </div>
              </div>
            )}

            {selectedDocs.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-brand-50/60 px-5 py-2" role="status">
                <p className="text-sm font-medium text-slate-900 tabular-nums">{selectedDocs.length} selected</p>
                <div className="flex items-center gap-2">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelected(new Set())}>
                    Clear selection
                  </button>
                  <button type="button" className="btn btn-outline btn-sm text-red-600" onClick={() => setPending({ kind: "many", docs: selectedDocs })}>
                    Delete selected
                  </button>
                </div>
              </div>
            )}

            {documents.length === 0 ? (
              <EmptyState icon={FileText} title="No documents yet">
                {canUpload ? (
                  <>
                    <p>Upload a PDF, Word, text, spreadsheet or slide file, and the AI can answer questions from it.</p>
                    <button type="button" className="btn btn-dark mt-3" onClick={() => setUploadOpen(true)}>
                      <Plus className="h-4 w-4" aria-hidden /> Upload your first file
                    </button>
                  </>
                ) : (
                  "Ask an administrator of this workspace to upload documents."
                )}
              </EmptyState>
            ) : visible.length === 0 ? (
              <EmptyState icon={FileText} title="No matching documents">
                <p>Nothing matches this search and status.</p>
                <button
                  type="button"
                  className="btn btn-outline mt-3"
                  onClick={() =>
                    changeView(() => {
                      setQuery("");
                      setFilter("all");
                    })
                  }
                >
                  Clear filters
                </button>
              </EmptyState>
            ) : (
              <>
                <div className="border-t border-slate-100">{desktop ? <DocumentTable {...listProps} /> : <DocumentCards {...listProps} />}</div>
                <Pagination page={currentPage} pageSize={PAGE_SIZE} total={visible.length} filtered={narrowed} onPage={goToPage} />
              </>
            )}
          </>
        )}
      </section>

      <UploadDialog open={uploadOpen} onClose={() => setUploadOpen(false)} onUploaded={() => void refresh()} />

      {details && (
        <DocumentDetails
          doc={details}
          canChat={canChat}
          canDelete={canDelete}
          onClose={() => setDetailsId(null)}
          onChat={(href) => router.push(href)}
          onDelete={(doc) => setPending({ kind: "one", doc })}
        />
      )}

      {pending && (
        <ConfirmDialog
          key={pending.kind === "one" ? pending.doc.id : "many"}
          title={pending.kind === "one" ? "Delete this document?" : `Delete ${pending.docs.length} documents?`}
          confirmLabel={pending.kind === "one" ? "Delete" : `Delete ${pending.docs.length} documents`}
          tone="danger"
          onCancel={() => setPending(null)}
          onConfirm={() => runDelete(pending)}
        >
          {pending.kind === "one" ? (
            <p>
              Delete <strong className="font-semibold break-words">{pending.doc.filename}</strong>? Its index will be removed and it will no longer be used for answers.
            </p>
          ) : (
            <>
              <p>
                Delete <strong className="font-semibold">{pending.docs.length}</strong> selected {pending.docs.length === 1 ? "document" : "documents"}? Their indexes will be removed and they will no
                longer be used for answers. This cannot be undone.
              </p>
              {progress && (
                <p role="status" className="tabular-nums">
                  Deleting {progress.done} of {progress.total}…
                </p>
              )}
            </>
          )}
        </ConfirmDialog>
      )}

      {toast && <Toast>{toast}</Toast>}
    </>
  );
}
