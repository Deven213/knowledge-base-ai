"use client";

import type { LaidOutSection } from "@/lib/answer-layout";
import type { AnswerUIText } from "@/lib/languages";
import type { CitationDTO } from "@/lib/types";
import { CompareCards, DataTable, NumberBadge, PointList, QuestionList, StepList } from "./AnswerBlocks";
import { LabelledBox, ResponseCallout } from "./ResponseCallout";
import { citationLabel, SourceChip } from "./ResponseSources";
import { noteTextRenderer, type RenderText } from "./render-text";

/** The body of a section: its bullets (as points, steps or questions), comparison cards and table, in that order. */
function SectionBody({ section, render }: { section: LaidOutSection["section"]; render: RenderText }) {
  const bullets = section.bullets ?? [];
  return (
    <>
      {bullets.length > 0 &&
        (section.numbered ? <StepList items={bullets} render={render} /> : section.display === "questions" ? <QuestionList items={bullets} render={render} /> : <PointList items={bullets} render={render} />)}
      {section.groups && <CompareCards groups={section.groups} render={render} />}
      {section.table && <DataTable table={section.table} render={render} />}
    </>
  );
}

/**
 * One section of the answer: a white card with its title (and number, in a longer answer), its text, points, steps,
 * comparison cards or table, its callout, and the sources that support it. A warning or critical section puts its content in
 * a red box, so a caution is never mistaken for ordinary information.
 */
export function SectionCard({
  id,
  item,
  citations,
  ui,
  italic,
  onCite,
}: {
  id: string;
  item: LaidOutSection;
  citations: CitationDTO[];
  ui: AnswerUIText;
  /** Quotes are set in italic for Latin scripts only (Devanagari and Gujarati have no italic). */
  italic: boolean;
  onCite: (n: number) => void;
}) {
  const { section, number, tone } = item;
  const byIndex = (n: number) => citations.find((c) => c.index === n);
  // One chip per distinct document/page range cited by this section.
  const refs = [...new Map((section.citations ?? []).map((n) => [citationLabel(byIndex(n)), n])).entries()].filter(([label]) => label);
  // A single source already shows as the chip below, so repeated inline markers are dropped.
  const render = noteTextRenderer(citations, onCite, false, refs.length <= 1);
  const renderQuote = noteTextRenderer(citations, onCite, italic, refs.length <= 1);

  const text = section.content ? <p className="text-[0.88rem] leading-relaxed text-ans-ink-2">{render(section.content)}</p> : null;

  return (
    <section id={id} aria-labelledby={`${id}-title`} data-tone={tone} className="scroll-mt-28 rounded-[10px] border border-ans-line bg-ans-card px-4 py-[18px] sm:px-5">
      <h4 id={`${id}-title`} className="mb-2.5 flex items-center gap-2 text-base leading-snug font-semibold text-ans-heading">
        {number !== null && <NumberBadge>{number}</NumberBadge>}
        <span className="min-w-0">{section.title}</span>
      </h4>
      <div className="space-y-3">
        {tone === "default" ? (
          <>
            {text}
            <SectionBody section={section} render={render} />
          </>
        ) : (
          // A caution the sources state: red box, labelled "Warning" or "Red flag" (icon and word, never colour alone).
          <LabelledBox type={tone} label={ui.callouts[tone === "critical" ? "critical" : "warning"]}>
            {text}
            <SectionBody section={section} render={render} />
          </LabelledBox>
        )}
        {section.callout && <ResponseCallout callout={section.callout} ui={ui} render={render} renderQuote={renderQuote} />}
        {refs.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span className="text-[0.72rem] font-semibold text-ans-ink-2">{ui.source}</span>
            {refs.map(([label, n]) => (
              <SourceChip key={label} citation={byIndex(n)!} onClick={() => onCite(n)} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
