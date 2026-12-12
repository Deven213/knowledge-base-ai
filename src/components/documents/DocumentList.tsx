"use client";

import { useEffect, useRef } from "react";
import { ExternalLink, FileText, Info, MessageSquare, Trash2 } from "lucide-react";
import { Badge, formatBytes, formatDate, TableFrame, type MenuItem } from "@/components/ui";
import { INTEGRATION_META } from "@/lib/integrations";
import type { DocumentDTO } from "@/lib/types";
import { chatAction, docState, failureText, typeLabel } from "./model";
import { RowActionMenu } from "./RowActionMenu";
import { StatusBadge } from "./StatusBadge";

interface ListProps {
  documents: DocumentDTO[];
  selected: Set<string>;
  /** Checkboxes (and so "Delete selected") only for a person who may delete documents. */
  selectable: boolean;
  canDelete: boolean;
  canChat: boolean;
  onToggle: (id: string) => void;
  onToggleAll: (checked: boolean) => void;
  onOpen: (doc: DocumentDTO) => void;
  onDelete: (doc: DocumentDTO) => void;
  onChat: (href: string) => void;
}

function rowMenu(doc: DocumentDTO, { canDelete, canChat, onOpen, onDelete, onChat }: ListProps): MenuItem[] {
  const chat = canChat ? chatAction(doc) : null;
  return [
    { label: "View details", icon: Info, onSelect: () => onOpen(doc) },
    ...(chat ? [{ label: chat.label, icon: MessageSquare, onSelect: () => onChat(chat.href) }] : []),
    ...(canDelete ? [{ label: "Delete", icon: Trash2, danger: true, onSelect: () => onDelete(doc) }] : []),
  ];
}

/** A 36 px touch target around a checkbox. */
function Check({ checked, onChange, label, indeterminate = false }: { checked: boolean; onChange: (checked: boolean) => void; label: string; indeterminate?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <label className="flex h-9 w-9 cursor-pointer items-center justify-center">
      <input ref={ref} type="checkbox" aria-label={label} checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 cursor-pointer rounded accent-brand-600" />
    </label>
  );
}

/** The source of an imported document (Website, Google Drive, OneDrive), linking to where it came from when that is known. */
export function SourceBadge({ doc }: { doc: DocumentDTO }) {
  if (!doc.source) return null;
  const label = INTEGRATION_META[doc.source.type].sourceLabel;
  return (
    <Badge tone="blue">
      {label}
      {doc.source.url && (
        <a href={doc.source.url} target="_blank" rel="noopener noreferrer" aria-label={`Open the ${label} source of ${doc.filename}`} className="hover:text-blue-900">
          <ExternalLink className="h-3 w-3" aria-hidden />
        </a>
      )}
    </Badge>
  );
}

/** What is wrong with a document that cannot be searched, in plain words, with the way out close by (nothing for a healthy one). */
function Problem({ doc, onDelete, canDelete }: { doc: DocumentDTO; onDelete: (doc: DocumentDTO) => void; canDelete: boolean }) {
  const state = docState(doc);
  if (state === "failed") {
    return (
      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-red-700">
        <span className="min-w-0 break-words">{failureText(doc)}</span>
        {canDelete && (
          <button
            type="button"
            onClick={() => onDelete(doc)}
            className="inline-flex min-h-8 items-center gap-1 rounded-md px-1.5 font-medium text-red-700 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-brand-500"
            aria-label={`Delete ${doc.filename}`}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden /> Delete
          </button>
        )}
      </p>
    );
  }
  if (state === "reindex") return <p className="mt-1 text-xs text-amber-700">Embedding model changed. Delete and re-upload it to make it searchable.</p>;
  return null;
}

const nameClass =
  "line-clamp-2 rounded text-left font-medium break-words text-slate-900 hover:text-brand-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500";

/**
 * The table (drawn from the `md` breakpoint up, see useIsDesktop). The name gets the room: Added shows from `xl`, and Type and Passages
 * from `2xl`; below those widths they sit in a small line under the name instead, so a tablet never needs sideways scrolling.
 */
export function DocumentTable(props: ListProps) {
  const { documents, selected, selectable, onToggle, onToggleAll, onOpen, canDelete, onDelete } = props;
  const pageSelected = documents.filter((d) => selected.has(d.id)).length;
  const all = documents.length > 0 && pageSelected === documents.length;
  return (
    <TableFrame>
      <table className="kb-table [&_td]:px-3 [&_th]:px-3">
        <caption className="sr-only">Documents</caption>
        <thead>
          <tr>
            {selectable && (
              <th scope="col" className="w-10 !px-1">
                <div className="flex justify-center">
                  <Check checked={all} indeterminate={pageSelected > 0 && !all} onChange={onToggleAll} label="Select all documents on this page" />
                </div>
              </th>
            )}
            <th scope="col">Name</th>
            <th scope="col" className="hidden 2xl:table-cell">
              Type
            </th>
            <th scope="col" className="text-right">
              Pages
            </th>
            <th scope="col" className="hidden text-right 2xl:table-cell">
              Passages
            </th>
            <th scope="col" className="text-right">
              Size
            </th>
            <th scope="col" className="hidden xl:table-cell">
              Added
            </th>
            <th scope="col">Status</th>
            <th scope="col" className="w-10">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {documents.map((doc) => (
            <tr key={doc.id} data-selected={selected.has(doc.id)}>
              {selectable && (
                <td className="!px-1">
                  <div className="flex justify-center">
                    <Check checked={selected.has(doc.id)} onChange={() => onToggle(doc.id)} label={`Select ${doc.filename}`} />
                  </div>
                </td>
              )}
              <td className="w-full max-w-0 min-w-44">
                <div className="flex min-w-0 items-start gap-2">
                  <FileText className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                  <div className="min-w-0">
                    <button type="button" onClick={() => onOpen(doc)} title={doc.filename} className={nameClass}>
                      {doc.filename}
                    </button>
                    <p className="mt-0.5 text-xs text-slate-500 2xl:hidden">
                      {typeLabel(doc)} · <span className="tabular-nums">{doc.chunkCount.toLocaleString()}</span> passages
                      <span className="xl:hidden"> · {formatDate(doc.createdAt)}</span>
                    </p>
                    {doc.source && (
                      <div className="mt-1">
                        <SourceBadge doc={doc} />
                      </div>
                    )}
                    <Problem doc={doc} onDelete={onDelete} canDelete={canDelete} />
                  </div>
                </div>
              </td>
              <td className="hidden whitespace-nowrap 2xl:table-cell">{typeLabel(doc)}</td>
              <td className="text-right whitespace-nowrap tabular-nums">{doc.pageCount ?? "–"}</td>
              <td className="hidden text-right whitespace-nowrap tabular-nums 2xl:table-cell">{doc.chunkCount.toLocaleString()}</td>
              <td className="text-right whitespace-nowrap tabular-nums">{formatBytes(doc.sizeBytes)}</td>
              <td className="hidden whitespace-nowrap xl:table-cell">{formatDate(doc.createdAt)}</td>
              <td>
                <StatusBadge doc={doc} />
              </td>
              <td className="!px-1">
                <RowActionMenu label={`Actions for ${doc.filename}`} items={rowMenu(doc, props)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableFrame>
  );
}

/** Below the `md` breakpoint the same documents are cards: name, the facts on one wrapped line, the status, and anything that needs fixing. */
export function DocumentCards(props: ListProps) {
  const { documents, selected, selectable, onToggle, onToggleAll, onOpen, canDelete, onDelete } = props;
  const pageSelected = documents.filter((d) => selected.has(d.id)).length;
  const all = documents.length > 0 && pageSelected === documents.length;
  return (
    <div>
      {selectable && (
        <div className="flex items-center gap-1 border-b border-slate-100 px-3 py-1">
          <Check checked={all} indeterminate={pageSelected > 0 && !all} onChange={onToggleAll} label="Select all documents on this page" />
          <span className="text-xs text-slate-500">Select all on this page</span>
        </div>
      )}
      <ul className="divide-y divide-slate-100">
        {documents.map((doc) => (
          <li key={doc.id} data-selected={selected.has(doc.id)} className="flex items-start gap-1 px-3 py-3 data-[selected=true]:bg-brand-50/60">
            {selectable && <Check checked={selected.has(doc.id)} onChange={() => onToggle(doc.id)} label={`Select ${doc.filename}`} />}
            <div className={`min-w-0 flex-1 pt-1.5 ${selectable ? "" : "pl-2"}`}>
              <button type="button" onClick={() => onOpen(doc)} className={`block w-full text-sm ${nameClass}`} title={doc.filename}>
                {doc.filename}
              </button>
              <p className="mt-0.5 text-xs text-slate-500">
                {typeLabel(doc)} · {formatBytes(doc.sizeBytes)}
                {doc.pageCount ? ` · ${doc.pageCount} pages` : ""} · <span className="tabular-nums">{doc.chunkCount.toLocaleString()}</span> passages · {formatDate(doc.createdAt)}
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <StatusBadge doc={doc} />
                <SourceBadge doc={doc} />
              </div>
              <Problem doc={doc} onDelete={onDelete} canDelete={canDelete} />
            </div>
            <RowActionMenu label={`Actions for ${doc.filename}`} items={rowMenu(doc, props)} />
          </li>
        ))}
      </ul>
    </div>
  );
}
