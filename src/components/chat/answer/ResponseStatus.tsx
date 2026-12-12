"use client";

import { AlertTriangle, RotateCcw } from "lucide-react";
import { AnswerHeaderBar } from "./AnswerHeaderBar";

const shell = "kb-answer w-full max-w-4xl rounded-xl border border-ans-line bg-ans-page shadow-sm";

/** After this many seconds the placeholder says the answer is slower than usual. */
export const SLOW_ANSWER_SECONDS = 25;

/**
 * While an answer is generated: ONE placeholder shaped like the real page (title bar, key takeaway, a section card).
 * `elapsedSeconds` is the real time waited so far; it is shown from 4 s on, and past SLOW_ANSWER_SECONDS the title says it is slower than usual.
 */
export function ResponseSkeleton({ elapsedSeconds = 0 }: { elapsedSeconds?: number }) {
  const slow = elapsedSeconds >= SLOW_ANSWER_SECONDS;
  const title = slow ? "Still working… this is taking longer than usual" : elapsedSeconds >= 4 ? `Preparing your answer… ${elapsedSeconds}s` : "Preparing your answer…";
  return (
    <article aria-busy="true" aria-label="AI is preparing your answer" className={shell}>
      <AnswerHeaderBar title={title} lang="en" />
      <div className="motion-safe:animate-pulse space-y-3.5 p-3 sm:p-5" aria-hidden>
        <div className="space-y-2 rounded-r-[10px] border border-l-4 border-ans-line border-l-ans-orange/50 bg-ans-card px-[18px] py-4">
          <div className="h-3.5 w-11/12 rounded bg-ans-line" />
          <div className="h-3.5 w-2/3 rounded bg-ans-line" />
        </div>
        <div className="space-y-3 rounded-[10px] border border-ans-line bg-ans-card px-5 py-[18px]">
          <div className="flex items-center gap-2">
            <div className="h-[22px] w-[22px] rounded-md bg-ans-orange-lt" />
            <div className="h-4 w-40 rounded bg-ans-line" />
          </div>
          {[92, 78, 85].map((w, i) => (
            <div key={i} className="flex items-center gap-2.5">
              <div className="h-1.5 w-1.5 rounded-full bg-ans-line" />
              <div className="h-3.5 rounded bg-ans-line" style={{ width: `${w}%` }} />
            </div>
          ))}
        </div>
        <div className="flex gap-1.5">
          <div className="h-7 w-44 rounded-full bg-ans-line" />
          <div className="h-7 w-28 rounded-full bg-ans-line" />
        </div>
      </div>
    </article>
  );
}

/** A failed answer: ONE response container with the reason and a retry. */
export function ResponseError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <article role="alert" aria-label="AI response failed" className={shell}>
      <AnswerHeaderBar title="Unable to generate this response." lang="en" />
      <div className="p-3 sm:p-5">
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-ans-danger/35 bg-ans-danger-lt px-3.5 py-3">
          <AlertTriangle className="h-4.5 w-4.5 shrink-0 text-ans-danger-ink" aria-hidden />
          <p className="min-w-0 flex-1 text-sm leading-relaxed text-ans-ink">{message}</p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 rounded-full bg-ans-action px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-ans-action/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ans-orange-strong"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Try again
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
