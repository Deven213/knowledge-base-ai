"use client";

import type { ReactNode } from "react";
import { hasCodeFence, splitCodeFences } from "@/lib/code-fences";
import type { CitationDTO } from "@/lib/types";
import { InlineText } from "../Markdown";
import { CodeBlock } from "./CodeBlock";
import { citationLabel, shortCitationLabel } from "./ResponseSources";

/** Inline source markers such as " [1]", "[2, 3]" or "[4-5]". */
const INLINE_MARKERS = /\s*\[\d+(?:\s*[,–-]\s*\d+)*\]/g;

/**
 * Renders model text with **bold** terms, *emphasis* and clickable source markers (shown as "p. 6", titled with the
 * document and page they point to). `italic` is true when the text sits in an italic block (a quote in a Latin script);
 * `dropMarkers` hides the markers when the section already shows its sources as chips.
 */
export function noteTextRenderer(citations: CitationDTO[], onCite: (n: number) => void, italic: boolean, dropMarkers = false) {
  const byIndex = (n: number) => citations.find((c) => c.index === n);
  const inline = (text: string) => (
    <InlineText
      text={dropMarkers ? text.replace(INLINE_MARKERS, "") : text}
      maxCitation={citations.length}
      onCite={onCite}
      titleFor={(n) => citationLabel(byIndex(n))}
      labelFor={(n) => shortCitationLabel(byIndex(n))}
      italicContext={italic}
    />
  );
  return function renderNoteText(text: string): ReactNode {
    if (!hasCodeFence(text)) return inline(text);
    // A fenced block of code is set apart in its own block; the prose around it keeps its markers and emphasis.
    return splitCodeFences(text).map((part, i) => (part.type === "code" ? <CodeBlock key={i} code={part.code} language={part.language || undefined} /> : <span key={i}>{inline(part.text)}</span>));
  };
}

export type RenderText = (text: string) => ReactNode;
