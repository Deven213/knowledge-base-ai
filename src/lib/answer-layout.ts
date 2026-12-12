import type { AIResponse, AIResponseSection } from "./ai-response";

// How one structured answer is laid out on the page. The model decides WHAT the answer contains (sections, steps, a
// comparison, a table, cautions); this only decides how that is arranged, and it never rewrites, shortens or drops a word:
//
//   not-found  the documents don't answer: a single plain notice, nothing else
//   brief      one or two sections: a compact card (title bar, key takeaway, the sections), no tab bar, no numbers
//   guide      three or more sections: the same card plus a row of section tabs and numbered section cards, so a long answer
//              has a clear hierarchy and can be jumped through
//
// Every section is always shown in full, in the order the model wrote it. Cautions are never collapsed or hidden.

/** From this many sections an answer is a guide (tab bar and numbered cards). */
export const GUIDE_MIN_SECTIONS = 3;

export type AnswerMode = "not-found" | "brief" | "guide";
export type SectionTone = "default" | "warning" | "critical";

export interface LaidOutSection {
  section: AIResponseSection;
  /** The number in the section's badge; null when the answer is not a guide. */
  number: number | null;
  /** warning and critical sections are drawn as a red box; everything else is a normal card. */
  tone: SectionTone;
  /** The label on the section's tab: the model's own 1–3 word tab, else the heading. */
  tab: string;
  /** Red-flag tab (highlighted): a warning or critical section, or one that carries a critical callout. */
  flag: boolean;
}

export interface AnswerLayout {
  mode: AnswerMode;
  title?: string;
  summary?: string;
  sections: LaidOutSection[];
}

const toneOf = (section: AIResponseSection): SectionTone => (section.kind === "critical" ? "critical" : section.kind === "warning" ? "warning" : "default");

/** The layout of one answer. A "not found" answer has only its summary. */
export function buildAnswerLayout(response: AIResponse): AnswerLayout {
  if (!response.found) return { mode: "not-found", title: response.title, summary: response.summary, sections: [] };
  const guide = response.sections.length >= GUIDE_MIN_SECTIONS;
  return {
    mode: guide ? "guide" : "brief",
    title: response.title,
    summary: response.summary,
    sections: response.sections.map((section, i) => {
      const tone = toneOf(section);
      return {
        section,
        number: guide ? i + 1 : null,
        tone,
        tab: section.tab?.trim() || section.title,
        flag: tone !== "default" || section.callout?.type === "critical",
      };
    }),
  };
}

/** The answer has at least one caution (a warning or critical section, or a warning, important or critical callout). */
export function hasCautions(layout: AnswerLayout): boolean {
  return layout.sections.some((s) => s.tone !== "default" || (s.section.callout && ["important", "warning", "critical"].includes(s.section.callout.type)));
}
