import type { AISource, AIResponse, AIResponseSection } from "@/lib/ai-response";
import type { AnswerLayout } from "@/lib/answer-layout";
import type { AnswerUIText } from "@/lib/languages";
import type { CitationDTO } from "@/lib/types";
import { citationLabel, describeCitation } from "./ResponseSources";

// Plain text for "Copy answer": the answer in reading order, with its labels in the answer's language and the references
// spelled out (so it can be pasted into a record and still be checked). Everything shown on screen is included (every section,
// comparison, table, caution and quote): copying must never lose a warning. Display markers (**bold**, [n]) are removed.

const plain = (text: string) =>
  text
    .replace(/\s*\[\d+(?:\s*[,–-]\s*\d+)*\]/g, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*(?!\s)([^*\n]+?)(?<!\s)\*/g, "$1")
    .trim();

/** "Metformin.pdf — Page 6" for a source card, from its first citation when there is one. */
function sourceLabel(source: AISource, citations: CitationDTO[]): string {
  const first = citations.find((c) => c.index === source.citationIndexes[0]);
  if (first) return citationLabel(first);
  const d = describeCitation({ filename: source.documentName, pageStart: source.pageStart, pageEnd: source.pageEnd, source: source.origin });
  return d.detail ? `${d.title} — ${d.detail}` : d.title;
}

const tableLines = (table: NonNullable<AIResponseSection["table"]>): string[] => [table.headers.map(plain).join(" | "), ...table.rows.map((r) => r.map(plain).join(" | "))];

export function answerToText(response: AIResponse, layout: AnswerLayout, sources: AISource[], citations: CitationDTO[], ui: AnswerUIText): string {
  const lines: string[] = [];
  if (response.title) lines.push(plain(response.title), "");
  if (layout.mode === "not-found") {
    lines.push(`${ui.note.notEstablished}${layout.summary ? `: ${plain(layout.summary)}` : ""}`);
    return lines.join("\n").trim();
  }

  if (layout.summary) lines.push(plain(layout.summary), "");
  for (const { section: s, number, tone } of layout.sections) {
    lines.push(number !== null ? `${number}. ${plain(s.title)}` : plain(s.title));
    if (tone !== "default") lines.push(`${ui.callouts[tone === "critical" ? "critical" : "warning"]}:`);
    if (s.content) lines.push(plain(s.content));
    (s.bullets ?? []).forEach((b, i) => lines.push(s.numbered ? `${i + 1}. ${plain(b)}` : s.display === "questions" ? `? ${plain(b)}` : `- ${plain(b)}`));
    for (const g of s.groups ?? []) {
      lines.push(`${plain(g.label)}:`);
      g.bullets.forEach((b) => lines.push(`- ${plain(b)}`));
    }
    if (s.table) lines.push(...tableLines(s.table));
    if (s.callout) lines.push(`${s.callout.label || ui.callouts[s.callout.type]}: ${plain(s.callout.text)}`);
    lines.push("");
  }
  if (sources.length > 0) lines.push(`${ui.note.reference}: ${sources.map((s) => sourceLabel(s, citations)).join("; ")}`);
  else lines.push(ui.note.noSourceCited);
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
