"use client";

import { useCallback, useId, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Clock, CloudUpload, FileText, RotateCcw, X, XCircle } from "lucide-react";
import { api } from "@/lib/api";
import { DOCUMENT_ACCEPT, DOCUMENT_EXTENSIONS, extensionOf } from "@/lib/attachments";
import { formatBytes, Modal, ProgressBar, Spinner } from "../ui";

/**
 * Where one file is: waiting its turn, sending its bytes (with a percentage), being read and indexed by the server (which does that
 * before it answers, so there is no percentage), then ready or failed. "rejected" never leaves the browser: the type or the file is not
 * acceptable, and the message says why.
 */
type Phase = "queued" | "uploading" | "processing" | "ready" | "failed" | "rejected";

interface Item {
  id: number;
  file: File;
  phase: Phase;
  /** Percentage of the file's bytes sent, 0–100. */
  progress: number;
  message?: string;
}

const SUPPORTED = "PDF, Word (DOCX), text (TXT, MD), CSV, Excel (XLSX) or PowerPoint (PPTX)";

/** Why a file cannot be added, or null. The server checks the real bytes again; this is the quick answer before anything is sent. */
function problemWith(file: File, existing: Item[]): string | null {
  const ext = extensionOf(file.name);
  if (!(ext in DOCUMENT_EXTENSIONS)) {
    return `${ext ? `${ext.slice(1).toUpperCase()} files are` : "This kind of file is"} not supported. Use ${SUPPORTED}.`;
  }
  if (file.size === 0) return "The file is empty.";
  const same = (i: Item) => i.phase !== "rejected" && i.file.name === file.name && i.file.size === file.size && i.file.lastModified === file.lastModified;
  if (existing.some(same)) return "This file is already in the list.";
  return null;
}

function Status({ item }: { item: Item }) {
  const size = formatBytes(item.file.size);
  switch (item.phase) {
    case "queued":
      return (
        <span className="inline-flex items-center gap-1 text-slate-500">
          <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden /> Waiting · {size}
        </span>
      );
    case "uploading":
      return (
        <span className="text-slate-600 tabular-nums">
          Uploading {item.progress}% · {size}
        </span>
      );
    case "processing":
      return <span className="text-slate-600">Processing… reading and indexing the file</span>;
    case "ready":
      return (
        <span className="inline-flex items-center gap-1 text-emerald-700">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden /> Ready · {item.message}
        </span>
      );
    case "failed":
      return (
        <span className="inline-flex items-start gap-1 text-red-700">
          <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /> <span className="min-w-0 break-words">Failed · {item.message}</span>
        </span>
      );
    default:
      return (
        <span className="inline-flex items-start gap-1 text-red-700">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /> <span className="min-w-0 break-words">Not added · {item.message}</span>
        </span>
      );
  }
}

export function UploadDialog({ open, onClose, onUploaded }: { open: boolean; onClose: () => void; onUploaded: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const hintId = useId();
  // The list lives in a ref as well as in state: the upload loop reads the newest list after every file (a queued file may have been
  // removed meanwhile), and a state value captured when the loop started would be out of date.
  const itemsRef = useRef<Item[]>([]);
  const nextId = useRef(1);
  const running = useRef(false);
  const [items, setItems] = useState<Item[]>([]);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);

  const commit = useCallback((change: (current: Item[]) => Item[]) => {
    itemsRef.current = change(itemsRef.current);
    setItems(itemsRef.current);
  }, []);
  const patch = useCallback((id: number, changes: Partial<Item>) => commit((current) => current.map((it) => (it.id === id ? { ...it, ...changes } : it))), [commit]);

  function addFiles(files: FileList | File[]) {
    const incoming: Item[] = [];
    for (const file of Array.from(files)) {
      const problem = problemWith(file, [...itemsRef.current, ...incoming]);
      incoming.push({ id: nextId.current++, file, phase: problem ? "rejected" : "queued", progress: 0, ...(problem ? { message: problem } : {}) });
    }
    commit((current) => [...current, ...incoming]);
  }

  async function run() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      for (;;) {
        const next = itemsRef.current.find((i) => i.phase === "queued");
        if (!next) break;
        patch(next.id, { phase: "uploading", progress: 0, message: undefined });
        let outcome: Partial<Item>;
        try {
          const doc = await api.uploadDocumentWithProgress(next.file, (percent) =>
            // 100 = every byte has reached the server; from here it is reading and indexing the file.
            commit((current) => current.map((it) => (it.id === next.id && it.phase === "uploading" ? { ...it, progress: percent, phase: percent >= 100 ? "processing" : "uploading" } : it))),
          );
          outcome =
            doc?.status === "ready"
              ? { phase: "ready", progress: 100, message: `indexed into ${doc.chunkCount} passage${doc.chunkCount === 1 ? "" : "s"}` }
              : { phase: "failed", message: doc?.error ?? "Processing failed" };
        } catch (err) {
          outcome = { phase: "failed", message: (err as Error).message };
        }
        patch(next.id, outcome);
        onUploaded();
      }
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  function retryFailed() {
    commit((current) => current.map((it) => (it.phase === "failed" ? { ...it, phase: "queued", progress: 0, message: undefined } : it)));
    void run();
  }

  function remove(id: number) {
    commit((current) => current.filter((it) => it.id !== id));
  }

  function close() {
    if (busy) return;
    commit(() => []);
    onClose();
  }

  const count = (phase: Phase) => items.filter((i) => i.phase === phase).length;
  const queued = count("queued");
  const ready = count("ready");
  const failed = count("failed");
  const working = count("uploading") + count("processing");
  const rejected = count("rejected");
  const sendable = items.length - rejected;
  const finished = ready + failed > 0 && queued === 0 && working === 0;

  return (
    <Modal
      open={open}
      title="Upload files"
      onClose={close}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={close} disabled={busy}>
            {finished ? "Done" : "Cancel"}
          </button>
          {!busy && failed > 0 && queued === 0 && (
            <button type="button" className="btn btn-outline" onClick={retryFailed}>
              <RotateCcw className="h-4 w-4" aria-hidden /> Retry {failed} failed
            </button>
          )}
          <button type="button" className="btn btn-dark" onClick={() => void run()} disabled={busy || queued === 0}>
            {busy ? <Spinner /> : <CloudUpload className="h-4 w-4" aria-hidden />}
            {busy ? "Uploading…" : queued > 0 ? `Upload ${queued} file${queued === 1 ? "" : "s"}` : "Upload files"}
          </button>
        </>
      }
    >
      <button
        type="button"
        disabled={busy}
        aria-describedby={hintId}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (!busy && e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
        }}
        className={`flex w-full flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:opacity-60 ${
          dragging ? "border-brand-500 bg-brand-50" : "border-slate-300 hover:border-brand-500 hover:bg-slate-50"
        }`}
      >
        <CloudUpload className="mb-2 h-8 w-8 text-slate-400" aria-hidden />
        <span className="text-sm font-medium text-slate-900">Choose files to upload</span>
        <span className="mt-0.5 text-xs text-slate-500">or drag and drop them here</span>
      </button>
      <p id={hintId} className="mt-2 text-xs text-slate-500">
        Accepted: {SUPPORTED}.
      </p>
      <input
        ref={inputRef}
        type="file"
        accept={DOCUMENT_ACCEPT}
        multiple
        className="hidden"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          if (e.target.files?.length) addFiles(e.target.files);
          e.target.value = "";
        }}
      />

      {items.length > 0 && (
        <>
          {(ready > 0 || failed > 0 || working > 0) && (
            <p role="status" className="mt-4 text-sm font-medium text-slate-900 tabular-nums">
              {ready} of {sendable} ready
              {failed > 0 ? `, ${failed} failed` : ""}
              {working > 0 ? `, ${working} in progress` : ""}
              {queued > 0 ? `, ${queued} waiting` : ""}
              {rejected > 0 ? `, ${rejected} not added` : ""}
            </p>
          )}
          <ul className="mt-3 space-y-2">
            {items.map((it) => (
              <li key={it.id} className="rounded-lg border border-slate-200 px-3 py-2.5">
                <div className="flex items-start gap-3">
                  <FileText className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-900" title={it.file.name}>
                      {it.file.name}
                    </p>
                    <p className="mt-0.5 text-xs">
                      <Status item={it} />
                    </p>
                  </div>
                  {(it.phase === "queued" || it.phase === "rejected" || it.phase === "failed") && (
                    <button type="button" className="btn btn-ghost -mt-1 -mr-1.5 h-9 w-9 shrink-0 p-0" aria-label={`Remove ${it.file.name}`} onClick={() => remove(it.id)}>
                      <X className="h-4 w-4" aria-hidden />
                    </button>
                  )}
                </div>
                {it.phase === "uploading" && <ProgressBar className="mt-2" value={it.progress} label={`Uploading ${it.file.name}`} />}
                {it.phase === "processing" && (
                  <div role="progressbar" aria-label={`Processing ${it.file.name}`} aria-busy="true" className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div className="h-full w-full rounded-full bg-brand-600/70 motion-safe:animate-pulse" />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </Modal>
  );
}
