"use client";

import { SearchX } from "lucide-react";
import type { AIGroup, AIResponseSection } from "@/lib/ai-response";
import type { AnswerUIText } from "@/lib/languages";
import { LabelledBox } from "./ResponseCallout";
import type { RenderText } from "./render-text";

// The building blocks of an answer page, in the styles of the two approved reference pages: bullet points, numbered steps,
// a list of questions, side-by-side comparison cards, a compact table, the key-takeaway callout and the two notices.

/** The small orange number badge, used for section numbers and for steps. */
export function NumberBadge({ children }: { children: number }) {
  return (
    <span
      aria-hidden
      className="inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-md bg-ans-orange-lt text-[0.72rem] font-bold text-ans-orange-ink"
    >
      {children}
    </span>
  );
}

export function PointList({ items, render }: { items: string[]; render: RenderText }) {
  return (
    <ul className="list-disc space-y-[5px] pl-[1.1em] text-[0.9rem] leading-relaxed marker:text-ans-ink-2/60">
      {items.map((b, i) => (
        <li key={i}>{render(b)}</li>
      ))}
    </ul>
  );
}

/** Ordered steps: each one with its own number, never shortened. */
export function StepList({ items, render }: { items: string[]; render: RenderText }) {
  return (
    <ol className="space-y-2">
      {items.map((b, i) => (
        <li key={i} className="flex items-start gap-2.5 text-[0.9rem] leading-relaxed">
          <span className="mt-px">
            <NumberBadge>{i + 1}</NumberBadge>
          </span>
          <span className="min-w-0">{render(b)}</span>
        </li>
      ))}
    </ol>
  );
}

/** Things to ask or check, one per row, each with a question mark. */
export function QuestionList({ items, render }: { items: string[]; render: RenderText }) {
  return (
    <ul className="flex flex-col gap-[7px]">
      {items.map((b, i) => (
        <li key={i} className="flex items-start gap-[9px] rounded-md bg-ans-page px-[9px] py-[7px] text-[0.86rem] leading-relaxed">
          <span aria-hidden className="shrink-0 font-bold text-ans-orange-ink">
            ?
          </span>
          <span className="min-w-0">{render(b)}</span>
        </li>
      ))}
    </ul>
  );
}

/** A side-by-side comparison: one card per thing compared, next to each other from tablet width and stacked on a phone. */
export function CompareCards({ groups, render }: { groups: AIGroup[]; render: RenderText }) {
  const columns = groups.length === 3 ? "sm:grid-cols-2 lg:grid-cols-3" : "sm:grid-cols-2";
  return (
    <ul className={`grid grid-cols-1 gap-3 ${columns}`}>
      {groups.map((g, i) => (
        <li key={i} className="min-w-0">
          <div className="h-full rounded-lg border border-ans-line bg-ans-page px-[13px] py-[11px]">
            <h5 className="mb-1.5 text-[0.82rem] leading-snug font-semibold text-ans-orange-ink">{g.label}</h5>
            <ul className="list-disc space-y-1 pl-[1.1em] text-[0.86rem] leading-relaxed marker:text-ans-ink-2/60">
              {g.bullets.map((b, j) => (
                <li key={j}>{render(b)}</li>
              ))}
            </ul>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** The compact table of the reference pages: small headings, lines between rows, scrolls sideways on a narrow screen. */
export function DataTable({ table, render }: { table: NonNullable<AIResponseSection["table"]>; render: RenderText }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[340px] border-collapse text-left text-[0.84rem]">
        <thead>
          <tr>
            {table.headers.map((h, i) => (
              <th key={i} scope="col" className="border-b border-ans-line px-[9px] py-1.5 align-top text-[0.74rem] font-semibold text-ans-ink-2">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="text-ans-ink">
          {table.rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j} className="border-b border-ans-line px-[9px] py-1.5 align-top leading-relaxed">
                  {render(cell)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The key takeaway: the orange-edged callout at the top of the answer. */
export function AnswerSummary({ text, label, render }: { text: string; label: string; render: RenderText }) {
  return (
    <section aria-label={label} className="rounded-r-[10px] border border-l-4 border-ans-line border-l-ans-orange bg-ans-card px-3.5 py-3.5 sm:px-[18px]">
      <p className="text-[0.95rem] leading-relaxed text-ans-ink">{render(text)}</p>
    </section>
  );
}

/** The documents don't answer the question: said plainly, in a neutral card (it is not a warning). */
export function NotEstablished({ ui, text, render }: { ui: AnswerUIText; text?: string; render: RenderText }) {
  return (
    <div role="note" className="flex items-start gap-2.5 rounded-[10px] border border-ans-line bg-ans-card px-4 py-4 sm:px-5">
      <SearchX className="mt-0.5 h-5 w-5 shrink-0 text-ans-ink-2" aria-hidden />
      <div className="min-w-0 space-y-1">
        <p className="text-[0.78rem] font-bold text-ans-ink-2">{ui.note.notEstablished}</p>
        {text && <p className="text-[0.95rem] leading-relaxed text-ans-ink">{render(text)}</p>}
      </div>
    </div>
  );
}

/** Shown when an answer cites nothing: it is not presented as source-backed. */
export function NoSourceNotice({ ui }: { ui: AnswerUIText }) {
  return (
    <LabelledBox type="important" label={ui.callouts.important}>
      <p>{ui.note.noSourceCited}</p>
    </LabelledBox>
  );
}
