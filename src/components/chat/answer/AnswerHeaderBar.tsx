"use client";

import type { ReactNode } from "react";
import type { LaidOutSection } from "@/lib/answer-layout";

/**
 * The title bar of an answer, as in the approved reference pages: a navy bar with an orange rule under it, the answer's own title,
 * the language switch on the right and, for a longer answer, a row of section tabs that scroll sideways. It stays at the top
 * of the screen while its answer is being read.
 */
export function AnswerHeaderBar({
  title,
  lang,
  actions,
  tabs = [],
  tabsLabel,
  onJump,
}: {
  title: string | undefined;
  lang: string;
  actions?: ReactNode;
  /** The sections to offer as tabs (empty for a short answer: no tab row). */
  tabs?: LaidOutSection[];
  /** Accessible name of the tab row, in the answer's language. */
  tabsLabel?: string;
  onJump?: (index: number) => void;
}) {
  return (
    <header className="sticky top-0 z-10 rounded-t-xl border-b-[3px] border-ans-orange bg-ans-navy px-4 pt-3 pb-2.5 sm:px-5">
      <div className={`flex flex-wrap items-center justify-between gap-x-2.5 gap-y-2 ${tabs.length > 0 ? "mb-2" : ""}`}>
        <h3 lang={title ? lang : undefined} className="min-w-0 flex-1 basis-40 text-base leading-snug font-semibold text-white">
          {title || "Knowledge Base"}
        </h3>
        {actions && <div className="ml-auto shrink-0">{actions}</div>}
      </div>
      {tabs.length > 0 && (
        <nav aria-label={tabsLabel} lang={lang} className="kb-tabs -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
          {tabs.map((t, i) => (
            <button
              key={i}
              type="button"
              onClick={() => onJump?.(i)}
              data-flag={t.flag || undefined}
              className={`max-w-56 shrink-0 truncate rounded-full border px-[11px] py-[5px] text-[0.74rem] font-medium whitespace-nowrap transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white ${
                t.flag ? "border-ans-bar-flag-line bg-white/10 text-ans-bar-flag" : "border-white/20 bg-white/10 text-ans-bar-ink"
              }`}
            >
              {t.tab}
            </button>
          ))}
        </nav>
      )}
    </header>
  );
}
