import Link from "next/link";
import { FileText, MessageSquare } from "lucide-react";
import { StatusBadge } from "@/components/documents/StatusBadge";
import { SectionCard } from "@/components/ui";
import type { ConversationSummaryDTO, DocumentDTO } from "@/lib/types";
import { relativeTime } from "./format";

const rowClass =
  "flex items-center gap-3 px-5 py-3 transition-colors hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-500";

const linkClass = "text-sm font-medium text-brand-600 hover:underline";

/** Where a conversation opens: Chat, straight to that conversation. */
export const conversationHref = (id: string) => `/chat?conversation=${encodeURIComponent(id)}`;

/** Where a document is looked at: the Documents page with its details open. */
export const documentHref = (id: string) => `/admin/documents?doc=${encodeURIComponent(id)}`;

/** The newest conversations, newest first. `null` means they could not be loaded. */
export function RecentConversations({ conversations, canAsk, now }: { conversations: ConversationSummaryDTO[] | null; canAsk: boolean; now?: number }) {
  const recent = conversations ? [...conversations].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5) : [];
  return (
    <SectionCard
      title="Recent conversations"
      flush
      actions={
        <Link href="/chat" className={linkClass}>
          Open chat
        </Link>
      }
    >
      {conversations === null ? (
        <p className="px-5 pb-5 text-sm text-slate-500">Conversations could not be loaded right now.</p>
      ) : recent.length === 0 ? (
        <div className="px-5 pb-6 text-center">
          <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-400">
            <MessageSquare className="h-5 w-5" aria-hidden />
          </div>
          <p className="text-sm font-medium text-slate-900">No conversations yet</p>
          <p className="mt-0.5 text-sm text-slate-500">{canAsk ? "Ask a question and it will show up here." : "Upload a document first, then ask a question about it."}</p>
        </div>
      ) : (
        <ul className="divide-y divide-slate-100 border-t border-slate-100">
          {recent.map((c) => (
            <li key={c.id}>
              <Link href={conversationHref(c.id)} className={rowClass}>
                <MessageSquare className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-slate-900" title={c.title}>
                    {c.title}
                  </span>
                  <span className="block text-xs text-slate-500">
                    {c.messageCount} {c.messageCount === 1 ? "message" : "messages"}
                  </span>
                </span>
                <span className="shrink-0 text-xs text-slate-500">{relativeTime(c.updatedAt, now)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}

/** The newest documents with their status. `null` means they could not be loaded. */
export function RecentDocuments({
  documents,
  onUpload,
  now,
}: {
  documents: DocumentDTO[] | null;
  /** Opens the upload dialog from the empty state; null when the person may not upload. */
  onUpload: (() => void) | null;
  now?: number;
}) {
  const recent = documents ? [...documents].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5) : [];
  return (
    <SectionCard
      title="Recent documents"
      flush
      actions={
        <Link href="/admin/documents" className={linkClass}>
          View all
        </Link>
      }
    >
      {documents === null ? (
        <p className="px-5 pb-5 text-sm text-slate-500">Documents could not be loaded right now.</p>
      ) : recent.length === 0 ? (
        <div className="px-5 pb-6 text-center">
          <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-400">
            <FileText className="h-5 w-5" aria-hidden />
          </div>
          <p className="text-sm font-medium text-slate-900">No documents yet</p>
          {onUpload ? (
            <button type="button" className="btn btn-outline btn-sm mt-3" onClick={onUpload}>
              Upload a document
            </button>
          ) : (
            <p className="mt-0.5 text-sm text-slate-500">Ask an administrator to upload documents.</p>
          )}
        </div>
      ) : (
        <ul className="divide-y divide-slate-100 border-t border-slate-100">
          {recent.map((d) => (
            <li key={d.id}>
              <Link href={documentHref(d.id)} className={rowClass}>
                <FileText className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-slate-900" title={d.filename}>
                    {d.filename}
                  </span>
                  <span className="block text-xs text-slate-500">Added {relativeTime(d.createdAt, now)}</span>
                </span>
                <StatusBadge doc={d} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}
