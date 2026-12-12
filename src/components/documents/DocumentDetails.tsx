"use client";

import type { ReactNode } from "react";
import { ExternalLink, MessageSquare, Trash2 } from "lucide-react";
import { Alert, formatBytes, formatDate, Modal } from "@/components/ui";
import { INTEGRATION_META } from "@/lib/integrations";
import type { DocumentDTO } from "@/lib/types";
import { chatAction, docState, failureText, STATE_META, typeLabel } from "./model";
import { SourceBadge } from "./DocumentList";
import { StatusBadge } from "./StatusBadge";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-slate-100 py-2.5 last:border-b-0">
      <dt className="shrink-0 text-sm text-slate-500">{label}</dt>
      <dd className="min-w-0 text-right text-sm font-medium break-words text-slate-900 tabular-nums">{children}</dd>
    </div>
  );
}

/** Everything the server knows about one document, what its status means, and what can be done with it. */
export function DocumentDetails({
  doc,
  canChat,
  canDelete,
  onClose,
  onChat,
  onDelete,
}: {
  doc: DocumentDTO;
  canChat: boolean;
  canDelete: boolean;
  onClose: () => void;
  onChat: (href: string) => void;
  onDelete: (doc: DocumentDTO) => void;
}) {
  const state = docState(doc);
  const chat = canChat ? chatAction(doc) : null;
  return (
    <Modal
      open
      title="Document details"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Close
          </button>
          {canDelete && (
            <button type="button" className="btn btn-outline text-red-600" onClick={() => onDelete(doc)}>
              <Trash2 className="h-4 w-4" aria-hidden /> Delete
            </button>
          )}
          {chat && (
            <button type="button" className="btn btn-dark" onClick={() => onChat(chat.href)}>
              <MessageSquare className="h-4 w-4" aria-hidden /> {chat.label}
            </button>
          )}
        </>
      }
    >
      <h3 className="text-base font-semibold break-words text-slate-900">{doc.filename}</h3>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <StatusBadge doc={doc} />
        <SourceBadge doc={doc} />
      </div>
      <p className="mt-2 text-sm text-slate-600">{STATE_META[state].meaning}</p>
      {state === "failed" && (
        <div className="mt-3">
          <Alert>{failureText(doc)}</Alert>
        </div>
      )}

      <dl className="mt-4">
        <Row label="File type">{typeLabel(doc)}</Row>
        <Row label="Size">{formatBytes(doc.sizeBytes)}</Row>
        <Row label="Pages">{doc.pageCount ?? "Not available"}</Row>
        <Row label="Searchable passages">{doc.chunkCount.toLocaleString()}</Row>
        <Row label="Added">{formatDate(doc.createdAt, true)}</Row>
        {doc.source && (
          <Row label="Source">
            {doc.source.url ? (
              <a href={doc.source.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-brand-600 hover:underline">
                Open on {INTEGRATION_META[doc.source.type].sourceLabel} <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden />
              </a>
            ) : (
              INTEGRATION_META[doc.source.type].sourceLabel
            )}
          </Row>
        )}
      </dl>
      {!doc.source && <p className="mt-3 text-xs text-slate-500">The original file is not kept. The AI answers from the text and passages taken from it.</p>}
    </Modal>
  );
}
