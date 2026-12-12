import { docState } from "@/components/documents/model";
import type { DocumentDTO, StatsDTO } from "@/lib/types";

/**
 * The document numbers the dashboard shows. The totals come from the stats API. "Processing" is what is left after ready and failed
 * (the API has no separate count for it). "Needs re-index" is only known from the document list (a ready document indexed with an
 * older embedding model, which the AI skips): without the list it is 0 and `searchable` is simply the ready count.
 */
export function documentSummary(stats: StatsDTO, documents: DocumentDTO[] | null) {
  const { total, ready, failed, chunks, bytes } = stats.documents;
  const processing = Math.max(0, total - ready - failed);
  const reindex = documents ? documents.filter((d) => docState(d) === "reindex").length : 0;
  const searchable = Math.max(0, ready - reindex);
  return { total, ready, failed, processing, reindex, searchable, chunks, bytes };
}

export type DocumentSummary = ReturnType<typeof documentSummary>;
