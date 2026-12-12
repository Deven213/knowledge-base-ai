import Link from "next/link";
import { CheckCircle2, FileUp } from "lucide-react";
import { formatBytes, ProgressBar, SectionCard, StatTile } from "@/components/ui";
import { count } from "./format";
import type { DocumentSummary } from "./derive";

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** One line of "what to do next": what is wrong, and the filtered Documents list that fixes it. */
function Attention({ children, href, action }: { children: React.ReactNode; href?: string; action: string }) {
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm text-slate-700">
      <span className="min-w-0">{children}</span>
      {href && (
        <Link href={href} className="shrink-0 font-medium text-brand-600 hover:underline">
          {action}
        </Link>
      )}
    </li>
  );
}

/**
 * The first thing on the dashboard: how many documents the AI can search right now, and what to do about the ones it cannot.
 * With no documents at all it is the one next step instead.
 */
export function ReadinessCard({
  summary,
  documentsHref,
  onUpload,
  canUpload,
}: {
  summary: DocumentSummary;
  /** The Documents page, or null when the Documents module is off for this workspace. */
  documentsHref: string | null;
  /** Opens the upload dialog; null when the person may not upload. */
  onUpload: (() => void) | null;
  canUpload: boolean;
}) {
  const { total, searchable, processing, failed, reindex, chunks, bytes } = summary;
  const link = (status: string) => (documentsHref ? `${documentsHref}?status=${status}` : undefined);

  if (total === 0) {
    return (
      <SectionCard>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-slate-900">Add your first document</h2>
            <p className="mt-1 text-sm text-slate-500">
              {canUpload
                ? "Your workspace has no documents yet. Upload a PDF, Word, text, spreadsheet or slide file, and the AI can answer questions from it, with the pages it used."
                : "Your workspace has no documents yet. Ask an administrator to upload some, and the AI can answer questions from them."}
            </p>
          </div>
          {canUpload && onUpload && (
            <button type="button" className="btn btn-dark shrink-0" onClick={onUpload}>
              <FileUp className="h-4 w-4" aria-hidden /> Upload documents
            </button>
          )}
        </div>
      </SectionCard>
    );
  }

  const allReady = searchable === total;
  const pct = (searchable / total) * 100;
  return (
    <SectionCard>
      <p className="flex items-center gap-2 text-lg font-semibold text-slate-900">
        {allReady && <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden />}
        <span>
          {allReady
            ? `${total === 1 ? "Your document is" : `All ${count(total)} documents are`} ready for AI search`
            : `${count(searchable)} of ${count(total)} ${plural(total, "document is", "documents are")} ready for AI search`}
        </span>
      </p>
      <ProgressBar className="mt-3" value={pct} tone={allReady ? "good" : "brand"} label="Documents ready for AI search" />
      {allReady ? (
        <p className="mt-3 text-sm text-slate-500">
          {count(chunks)} searchable passages across {formatBytes(bytes)} of files.
        </p>
      ) : (
        <ul className="mt-3 space-y-1.5">
          {processing > 0 && (
            <Attention href={link("processing")} action="View processing">
              {count(processing)} {plural(processing, "is", "are")} still processing. {plural(processing, "It", "They")} will be searchable when indexing finishes.
            </Attention>
          )}
          {failed > 0 && (
            <Attention href={link("failed")} action="Review failed">
              {count(failed)} failed and can&apos;t be searched. Delete {plural(failed, "it", "them")} and upload again.
            </Attention>
          )}
          {reindex > 0 && (
            <Attention href={link("reindex")} action="View re-index list">
              {count(reindex)} {plural(reindex, "needs", "need")} re-indexing because the embedding model changed.
            </Attention>
          )}
        </ul>
      )}
    </SectionCard>
  );
}

/** The six numbers. A tile is a link where the number is a doorway into the Documents list. */
export function StatGrid({
  summary,
  conversations,
  questions,
  documentsHref,
}: {
  summary: DocumentSummary;
  conversations: number;
  questions: number;
  documentsHref: string | null;
}) {
  const { total, searchable, processing, failed, chunks, bytes } = summary;
  const link = (status: string) => (documentsHref ? `${documentsHref}?status=${status}` : undefined);
  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
      <StatTile label="Documents ready" value={count(searchable)} tone={total > 0 && searchable === total ? "good" : "default"} hint={`${count(total)} in total · ${formatBytes(bytes)}`} href={link("ready")} />
      <StatTile
        label="Processing"
        value={count(processing)}
        tone={processing > 0 ? "warn" : "default"}
        hint={processing > 0 ? "Being indexed now" : "Nothing waiting"}
        href={processing > 0 ? link("processing") : undefined}
      />
      <StatTile
        label="Failed"
        value={count(failed)}
        tone={failed > 0 ? "bad" : "default"}
        hint={failed > 0 ? "Could not be indexed" : "Nothing failed"}
        href={link("failed")}
      />
      <StatTile label="Searchable passages" value={count(chunks)} hint="Pieces of your documents the AI searches" />
      <StatTile label="Conversations" value={count(conversations)} />
      <StatTile label="Questions asked" value={count(questions)} />
    </div>
  );
}
