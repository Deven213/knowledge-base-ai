// Fenced code in model text: ```lang ... ```. The documents are mostly clinical, but a source can hold a command, a formula or a
// snippet, and the model may quote it. Splitting is done here, once, so the structured answer and the plain-text fallback agree.

export type TextPart = { type: "text"; text: string } | { type: "code"; code: string; language: string };

// An opening fence on its own line (optionally with a language), the code, then a closing fence. [\s\S] because the code spans lines.
const FENCE = /(^|\n)[ \t]*```([\w+#.-]{0,20})[ \t]*\n([\s\S]*?)\n?[ \t]*```[ \t]*(?=\n|$)/g;

/** Splits text into prose and code parts, in order. An unclosed fence is left as plain text (it is never swallowed). */
export function splitCodeFences(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const m of text.matchAll(FENCE)) {
    const start = (m.index ?? 0) + m[1]!.length;
    const before = text.slice(last, start);
    if (before.trim()) parts.push({ type: "text", text: before.replace(/^\n+/, "").replace(/\n+$/, "") });
    parts.push({ type: "code", code: m[3]!, language: m[2]! });
    last = (m.index ?? 0) + m[0].length;
  }
  const rest = text.slice(last);
  if (rest.trim() || parts.length === 0) parts.push({ type: "text", text: parts.length === 0 ? text : rest.replace(/^\n+/, "") });
  return parts;
}

export const hasCodeFence = (text: string): boolean => text.includes("```");

/** The text without its code blocks (for speech and other places where code makes no sense), with a short spoken stand-in. */
export function withoutCodeFences(text: string, stand_in = ""): string {
  if (!hasCodeFence(text)) return text;
  return splitCodeFences(text)
    .map((p) => (p.type === "text" ? p.text : stand_in))
    .filter(Boolean)
    .join("\n");
}
