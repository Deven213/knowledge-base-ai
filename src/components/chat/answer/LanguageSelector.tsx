"use client";

import { useRef } from "react";
import { LANGUAGES } from "@/lib/languages";
import { Spinner } from "../../ui";

/**
 * Per-response language switch: EN | हिं | ગુજ (radio group; arrow keys move between options). It sits on the navy title bar of
 * the answer, so it is drawn as the translucent pill of the approved reference pages with the active language in orange.
 * Changing it updates THIS response in place; it never adds a message. It stays usable while a language is being prepared:
 * the newest choice wins.
 */
export function LanguageSelector({
  value,
  onChange,
  busy,
}: {
  value: string;
  onChange: (code: string) => void;
  /** Language currently being generated (shows a spinner and blocks further changes). */
  busy: string | null;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(e: React.KeyboardEvent, index: number) {
    const last = LANGUAGES.length - 1;
    const next =
      e.key === "ArrowRight" || e.key === "ArrowDown" ? (index === last ? 0 : index + 1)
      : e.key === "ArrowLeft" || e.key === "ArrowUp" ? (index === 0 ? last : index - 1)
      : e.key === "Home" ? 0
      : e.key === "End" ? last
      : null;
    if (next === null) return;
    e.preventDefault();
    refs.current[next]?.focus();
  }

  return (
    <div role="radiogroup" aria-label="Response language" className="inline-flex shrink-0 gap-1 rounded-full border border-white/15 bg-white/10 p-[3px]">
      {LANGUAGES.map((l, i) => {
        const selected = l.code === value;
        const loading = busy === l.code;
        return (
          <button
            key={l.code}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-busy={loading || undefined}
            aria-label={l.label}
            lang={l.htmlLang}
            tabIndex={selected ? 0 : -1}
            onKeyDown={(e) => onKeyDown(e, i)}
            onClick={() => (!selected || busy) && onChange(l.code)} // while one is preparing, another choice (even the language shown) replaces it
            className={`inline-flex min-w-11 items-center justify-center gap-1 rounded-full px-3 py-[5px] text-[0.78rem] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white disabled:cursor-wait ${
              selected ? "bg-ans-orange-strong text-white" : "text-ans-bar-ink hover:bg-white/15 hover:text-white"
            }`}
          >
            {loading && <Spinner className="h-3 w-3" />}
            {l.shortLabel}
          </button>
        );
      })}
    </div>
  );
}
