"use client";

import type { ReactNode } from "react";
import { Check, Copy } from "lucide-react";

/** The foot of an answer: Listen and Copy on the left, the AI model and time on the right, then the one-line reminder (as the small note under the reference pages). */
export function AnswerFooter({
  listen,
  copied,
  onCopy,
  provenance,
  disclaimer,
  lang,
}: {
  /** The Listen button, when speech is on. */
  listen?: ReactNode;
  copied: boolean;
  onCopy: () => void;
  /** "Google Gemini · gemini-2.5-flash · 11 Dec 2026, 04:04" */
  provenance: string;
  disclaimer: string;
  lang: string;
}) {
  return (
    <footer className="px-3 pt-0.5 pb-3 text-ans-ink-2 sm:px-4">
      <div className="flex items-center gap-1">
        {listen}
        <button
          type="button"
          onClick={onCopy}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[0.74rem] font-medium hover:bg-ans-card hover:text-ans-heading focus-visible:outline-2 focus-visible:outline-ans-orange-strong"
          aria-label="Copy answer"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-ans-ok-ink" /> : <Copy className="h-3.5 w-3.5" />} {copied ? "Copied" : "Copy"}
        </button>
        <span className="ml-auto truncate pl-2 text-[0.74rem]">{provenance}</span>
      </div>
      <p lang={lang} className="mt-1 px-2 text-[0.74rem] leading-snug opacity-80">
        {disclaimer}
      </p>
    </footer>
  );
}
