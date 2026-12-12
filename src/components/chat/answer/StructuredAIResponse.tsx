"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import { buildSources } from "@/lib/ai-response";
import { buildAnswerLayout } from "@/lib/answer-layout";
import { getLanguage } from "@/lib/languages";
import { PROVIDER_LABELS, type MessageDTO } from "@/lib/types";
import { api } from "@/lib/api";
import { speechTextForAnswer } from "@/lib/speech-text";
import { Markdown } from "../Markdown";
import { TTSButton } from "../TTSButton";
import { Spinner } from "../../ui";
import { AnswerFooter } from "./AnswerFooter";
import { AnswerHeaderBar } from "./AnswerHeaderBar";
import { AnswerSummary, NoSourceNotice, NotEstablished } from "./AnswerBlocks";
import { LanguageSelector } from "./LanguageSelector";
import { answerToText } from "./answer-text";
import { noteTextRenderer } from "./render-text";
import { SectionCard } from "./SectionCard";
import { SourcePassages } from "./SourcePassages";

// ONE assistant message = ONE answer page, in the design of the two approved reference pages: a navy title bar (the answer's title, the
// language switch and, for a longer answer, a row of section tabs), the key takeaway, one white card per section (points, steps,
// a comparison, a table, boxes for cautions and quotes), then the references and the source passages behind one button, and a foot
// with Listen, Copy and the AI model. The model decided what the answer contains; lib/answer-layout.ts only arranges it. Document
// names, pages and excerpts come from the existing citations, never from the model.

function time(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

const prefersReducedMotion = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * One assistant response. Its language can be changed on its own: the SAME message is updated in
 * place (same question, same sources); other responses are unaffected.
 */
export function StructuredAIResponse({
  message,
  onMessageUpdate,
  onLanguageChosen,
  ttsEnabled = false,
}: {
  message: MessageDTO;
  /** Receives the updated message (same id) after a language change. */
  onMessageUpdate: (updated: MessageDTO) => void;
  /** Remembers the last chosen language as the default for new answers. */
  onLanguageChosen?: (code: string) => void;
  /** Show "Listen" (speech is generated only when clicked). */
  ttsEnabled?: boolean;
}) {
  const [showPassages, setShowPassages] = useState(false);
  const [highlighted, setHighlighted] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  /** The language being prepared (null = none). The answer shown stays as it is until that one is ready. */
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<{ language: string; text: string } | null>(null);

  const response = message.structured;
  const { citations } = message;
  const sources = response ? response.sources : buildSources(citations);
  const language = getLanguage(message.language);
  const ui = language.ui;
  const base = `resp-${message.id}`;
  const notFound = response ? !response.found : message.noContext;
  const layout = useMemo(() => (response ? buildAnswerLayout(response) : null), [response]);

  // Opening a source (a reference chip or an inline marker) opens the source passages at that passage.
  function cite(n: number) {
    setShowPassages(true);
    setHighlighted(n);
    requestAnimationFrame(() => document.getElementById(`src-${message.id}-${n}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  }

  // A section tab scrolls to its card (the cards leave room for the sticky title bar).
  function jump(index: number) {
    document.getElementById(`${base}-s${index}`)?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
  }

  // Another language can be chosen while one is still being prepared. Every choice gets a number; only the newest may
  // change what is shown, and the older request is abandoned (the server stops translating it).
  const choice = useRef(0);
  const pending = useRef<AbortController | null>(null);
  const pendingLanguage = useRef<string | null>(null); // the language being prepared, so repeated clicks on it don't start it over
  useEffect(
    () => () => {
      choice.current++;
      pending.current?.abort(); // leaving the page abandons the request
    },
    [],
  );

  async function changeLanguage(code: string) {
    if (code === pendingLanguage.current) return; // already on its way: clicking again must not send it twice or restart it
    const mine = ++choice.current;
    pending.current?.abort();
    setError(null);
    if (code === message.language) {
      pendingLanguage.current = null;
      setBusy(null); // back to the language already shown: nothing to fetch, and an older choice no longer applies
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    pendingLanguage.current = code;
    setBusy(code);
    try {
      const updated = await api.setMessageLanguage(message.id, code, controller.signal);
      if (mine !== choice.current) return; // a newer choice was made while this one was working
      onMessageUpdate(updated);
      onLanguageChosen?.(code);
    } catch (err) {
      if (mine !== choice.current || controller.signal.aborted) return;
      setError({ language: code, text: (err as Error).message });
    } finally {
      if (mine === choice.current) {
        pendingLanguage.current = null;
        setBusy(null);
      }
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(response && layout ? answerToText(response, layout, sources, citations, ui) : message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  }

  const render = noteTextRenderer(citations, cite, false);
  const provenance = `${message.provider ? `${PROVIDER_LABELS[message.provider]} · ${message.model} · ` : ""}${time(message.createdAt)}`;

  return (
    <article
      aria-label="AI response"
      aria-busy={!!busy}
      data-answer-mode={notFound ? "not-found" : (layout?.mode ?? "text")}
      className="kb-answer w-full max-w-4xl rounded-xl border border-ans-line bg-ans-page text-ans-ink shadow-sm"
    >
      <AnswerHeaderBar
        title={response?.title}
        lang={language.htmlLang}
        actions={<LanguageSelector value={message.language} onChange={(code) => void changeLanguage(code)} busy={busy} />}
        tabs={!notFound && layout?.mode === "guide" ? layout.sections : []}
        tabsLabel={ui.note.sections}
        onJump={jump}
      />
      {busy && (
        <>
          {/* Small, quiet progress: the answer below stays readable until the new language replaces it. */}
          <div className="mx-3 mt-3 h-0.5 overflow-hidden rounded bg-ans-line sm:mx-5" aria-hidden>
            <div className="h-full w-1/3 rounded bg-ans-orange motion-safe:animate-[language-progress_1.1s_ease-in-out_infinite]" />
          </div>
          <p className="mt-1.5 flex items-center gap-1.5 px-3 text-xs text-ans-ink-2 sm:px-5" role="status">
            <Spinner className="h-3 w-3" /> Translating to {getLanguage(busy).nativeName}…
          </p>
        </>
      )}

      {/* Content, in the response language (fixed labels follow it too). It fades in when a new language replaces the old one. */}
      <div
        key={message.language}
        lang={language.htmlLang}
        className={`space-y-3.5 p-3 transition-opacity duration-200 motion-safe:animate-[fade-in_250ms_ease-out] sm:p-5 ${busy ? "opacity-70" : ""}`}
      >
        {notFound ? (
          <NotEstablished ui={ui} text={response ? response.summary : message.content} render={render} />
        ) : layout ? (
          <>
            {layout.summary && <AnswerSummary label={ui.overview} text={layout.summary} render={render} />}
            {layout.sections.map((item, i) => (
              <SectionCard key={i} id={`${base}-s${i}`} item={item} citations={citations} ui={ui} italic={language.italic} onCite={cite} />
            ))}
          </>
        ) : (
          // Plain-text answers (older messages or unstructured output) in the same page.
          <div className="rounded-[10px] border border-ans-line bg-ans-card px-4 py-4 text-ans-ink sm:px-5">
            <Markdown text={message.content} maxCitation={citations.length} onCite={cite} />
          </div>
        )}

        {/* Language change failed: shown here, the current answer stays */}
        {error && (
          <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-ans-danger/35 bg-ans-danger-lt px-3.5 py-2.5 text-sm text-ans-ink">
            <span className="min-w-0 flex-1">
              Unable to generate the {getLanguage(error.language).label} response. {error.text}
            </span>
            <button
              type="button"
              onClick={() => void changeLanguage(error.language)}
              className="inline-flex items-center gap-1 rounded-full bg-ans-action px-3 py-1 text-xs font-semibold text-white hover:bg-ans-action/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ans-orange-strong"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Try again
            </button>
          </div>
        )}

        {/* References: always visible, so the evidence is one click away. An answer with no source says so. */}
        {sources.length > 0 ? (
          <SourcePassages
            base={base}
            messageId={message.id}
            sources={sources}
            citations={citations}
            ui={ui}
            open={showPassages}
            onToggle={() => setShowPassages((s) => !s)}
            highlighted={highlighted}
            onCite={cite}
          />
        ) : (
          !notFound && <NoSourceNotice ui={ui} />
        )}
      </div>

      <AnswerFooter
        listen={ttsEnabled && !busy ? <TTSButton messageId={message.id} text={speechTextForAnswer(response, message.content)} language={message.language} /> : undefined}
        copied={copied}
        onCopy={() => void copy()}
        provenance={provenance}
        disclaimer={ui.note.disclaimer}
        lang={language.htmlLang}
      />
    </article>
  );
}
