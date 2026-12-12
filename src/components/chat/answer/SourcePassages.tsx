"use client";

import { ChevronDown } from "lucide-react";
import type { AISource } from "@/lib/ai-response";
import type { AnswerUIText } from "@/lib/languages";
import type { CitationDTO } from "@/lib/types";
import { pageLabel, ReferenceList } from "./ResponseSources";

/**
 * The evidence card at the end of an answer: the references (one chip per document and page range, always visible, built from
 * retrieval and never from the model) and, behind one button, the passages the answer was written from. Opening a reference
 * chip or an inline "p. 6" marker opens the passage it points to and highlights it.
 */
export function SourcePassages({
  base,
  messageId,
  sources,
  citations,
  ui,
  open,
  onToggle,
  highlighted,
  onCite,
}: {
  base: string;
  messageId: string;
  sources: AISource[];
  citations: CitationDTO[];
  ui: AnswerUIText;
  open: boolean;
  onToggle: () => void;
  highlighted: number | null;
  onCite: (n: number) => void;
}) {
  const hasPassages = citations.length > 0;
  return (
    <section aria-labelledby={`${base}-reference`} className="rounded-[10px] border border-ans-line bg-ans-card px-4 py-3.5 sm:px-5">
      <h4 id={`${base}-reference`} className="mb-2 text-[0.78rem] font-bold text-ans-ink-2">
        {ui.note.reference}
      </h4>
      <ReferenceList sources={sources} citations={citations} onCite={onCite} />

      {hasPassages && (
        <div className="mt-2.5">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            aria-controls={`${base}-details`}
            className="-ml-2 inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[0.84rem] font-medium text-ans-orange-ink hover:bg-ans-orange-lt focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ans-orange-strong"
          >
            <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
            {open ? ui.note.hidePassages : `${ui.note.sourcePassages} (${citations.length})`}
          </button>
          <div id={`${base}-details`} hidden={!open} className="mt-2 border-t border-ans-line pt-3">
            <ul className="space-y-2">
              {citations.map((c) => (
                <li
                  key={c.index}
                  id={`src-${messageId}-${c.index}`}
                  className={`rounded-lg border p-2.5 text-[0.82rem] transition-colors ${highlighted === c.index ? "border-ans-orange bg-ans-orange-lt" : "border-ans-line bg-ans-page"} ${c.cited ? "" : "opacity-80"}`}
                >
                  <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded bg-ans-action px-1 text-[11px] font-semibold text-white">{c.index}</span>
                    <span className="min-w-0 truncate font-medium text-ans-ink">{c.filename}</span>
                    {pageLabel(c.pageStart, c.pageEnd) && <span className="shrink-0 text-ans-ink-2">{pageLabel(c.pageStart, c.pageEnd)}</span>}
                    {c.source === "attachment" && <span className="shrink-0 rounded bg-ans-line px-1 py-px text-[11px] font-medium text-ans-ink">Attachment</span>}
                    <span className="ml-auto shrink-0 text-ans-ink-2" title={c.score === null ? undefined : "Similarity score"}>
                      {c.cited ? "cited" : ""}
                      {c.cited && c.score !== null ? " · " : ""}
                      {c.score !== null && c.score.toFixed(2)}
                    </span>
                  </div>
                  <p className="leading-relaxed text-ans-ink-2">{c.excerpt}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}
