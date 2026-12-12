import { INTEGRATION_META } from "@/lib/integrations";
import { websiteHost } from "@/lib/knowledge-scope";
import type { DocumentDTO } from "@/lib/types";

/** What a document is to the AI right now. "ready" means searchable; the other three mean it is not (yet). */
export type DocState = "ready" | "processing" | "failed" | "reindex";

export type StatusFilter = "all" | DocState;

export const PAGE_SIZE = 25;

export function docState(doc: DocumentDTO): DocState {
  if (doc.status === "failed") return "failed";
  if (doc.status === "processing") return "processing";
  return doc.indexCurrent ? "ready" : "reindex";
}

/** Plain words for each state: the badge text, and what it means for the person. */
export const STATE_META: Record<DocState, { label: string; tone: "green" | "amber" | "red"; meaning: string }> = {
  ready: {
    label: "Indexed",
    tone: "green",
    meaning: "The AI can search this document and cite it in answers.",
  },
  processing: {
    label: "Processing",
    tone: "amber",
    meaning: "The document is being read and indexed. It can be used in answers as soon as this finishes.",
  },
  failed: {
    label: "Failed",
    tone: "red",
    meaning: "The document could not be read or indexed, so the AI cannot use it. Delete it, then upload it again or try another copy of the file.",
  },
  reindex: {
    label: "Re-index needed",
    tone: "amber",
    meaning:
      "This document was indexed with a different embedding model than the one in use now, so the AI skips it when it searches. Delete it and upload it again to make it searchable.",
  },
};

export function parseStatusParam(value: string | null | undefined): StatusFilter {
  return value === "ready" || value === "processing" || value === "failed" || value === "reindex" ? value : "all";
}

export function countStates(documents: DocumentDTO[]): Record<StatusFilter, number> {
  const counts: Record<StatusFilter, number> = { all: documents.length, ready: 0, processing: 0, failed: 0, reindex: 0 };
  for (const d of documents) counts[docState(d)]++;
  return counts;
}

export type SortKey = "newest" | "oldest" | "name" | "size" | "pages";

export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "name", label: "Name (A–Z)" },
  { value: "size", label: "Size (largest first)" },
  { value: "pages", label: "Pages (most first)" },
];

export function sortDocuments(documents: DocumentDTO[], sort: SortKey): DocumentDTO[] {
  const byName = (a: DocumentDTO, b: DocumentDTO) => a.filename.localeCompare(b.filename, undefined, { sensitivity: "base", numeric: true });
  const time = (d: DocumentDTO) => new Date(d.createdAt).getTime() || 0;
  const copy = [...documents];
  switch (sort) {
    case "oldest":
      return copy.sort((a, b) => time(a) - time(b) || byName(a, b));
    case "name":
      return copy.sort(byName);
    case "size":
      return copy.sort((a, b) => b.sizeBytes - a.sizeBytes || byName(a, b));
    case "pages":
      return copy.sort((a, b) => (b.pageCount ?? -1) - (a.pageCount ?? -1) || byName(a, b));
    default:
      return copy.sort((a, b) => time(b) - time(a) || byName(a, b));
  }
}

export function filterDocuments(documents: DocumentDTO[], query: string, filter: StatusFilter): DocumentDTO[] {
  const q = query.trim().toLowerCase();
  return documents.filter((d) => (!q || d.filename.toLowerCase().includes(q)) && (filter === "all" || docState(d) === filter));
}

/** Opens Chat with this document's source selected: the document itself, its website, or its cloud drive. */
export function chatAction(doc: DocumentDTO): { label: string; href: string } | null {
  if (doc.status !== "ready" || !doc.indexCurrent) return null;
  if (!doc.source) return { label: "Chat with this document", href: `/chat?source=document:${doc.id}` };
  if (doc.source.type === "website") {
    const host = websiteHost(doc.source.url);
    return host ? { label: `Chat with ${host}`, href: `/chat?source=website:${encodeURIComponent(host)}` } : null;
  }
  return { label: `Chat with ${INTEGRATION_META[doc.source.type].name}`, href: `/chat?source=${doc.source.type}` };
}

/** "PDF", "Docx", … from the file name; a web page for a crawled page. */
export function typeLabel(doc: DocumentDTO): string {
  if (doc.source?.type === "website") return "Web page";
  const dot = doc.filename.lastIndexOf(".");
  const ext = dot >= 0 ? doc.filename.slice(dot + 1) : "";
  if (!ext) return "File";
  return ext.length <= 4 ? ext.toUpperCase() : ext.charAt(0).toUpperCase() + ext.slice(1).toLowerCase();
}

/** The server's own explanation for a failed document, in a sentence a person can act on. */
export function failureText(doc: DocumentDTO): string {
  const reason = doc.error?.trim();
  return reason ? `Couldn't be indexed: ${reason}` : "Couldn't be indexed.";
}
