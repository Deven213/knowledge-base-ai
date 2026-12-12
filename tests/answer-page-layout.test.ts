import { describe, expect, it } from "vitest";
import type { AIResponse } from "@/lib/ai-response";
import { buildAnswerLayout, GUIDE_MIN_SECTIONS, hasCautions } from "@/lib/answer-layout";
import { getLanguage } from "@/lib/languages";
import { speechTextForAnswer } from "@/lib/speech-text";
import { answerToText } from "@/components/chat/answer/answer-text";
import type { CitationDTO } from "@/lib/types";

// How one answer is arranged on the page (the layout) and written as plain text (Copy and Listen). The model decides what the
// answer contains; none of this may rewrite, shorten or drop what it wrote.

const base = (over: Partial<AIResponse> = {}): AIResponse => ({ found: true, title: "Title", summary: "Key takeaway [1].", sections: [], sources: [], language: "en", ...over });
const sec = (title: string, over: Record<string, unknown> = {}) => ({ title, content: `${title} text [1].`, citations: [1], ...over });

const citation = (index: number, filename: string, page: number): CitationDTO => ({
  index,
  source: "knowledge_base",
  documentId: `d${index}`,
  filename,
  pageStart: page,
  pageEnd: page,
  excerpt: "x",
  score: 0.8,
  cited: true,
});

describe("how an answer is arranged", () => {
  it("is a brief for one or two sections, a guide from three: tabs and numbers only where a long answer needs them", () => {
    expect(GUIDE_MIN_SECTIONS).toBe(3);
    expect(buildAnswerLayout(base()).mode).toBe("brief"); // a takeaway alone is a brief
    const two = buildAnswerLayout(base({ sections: [sec("A"), sec("B")] }));
    expect(two.mode).toBe("brief");
    expect(two.sections.map((s) => s.number)).toEqual([null, null]);
    const three = buildAnswerLayout(base({ sections: [sec("A"), sec("B"), sec("C")] }));
    expect(three.mode).toBe("guide");
    expect(three.sections.map((s) => s.number)).toEqual([1, 2, 3]);
  });

  it("keeps every section, in the order the model wrote them, with nothing rewritten", () => {
    const response = base({ sections: [sec("Last first", { bullets: ["x", "y"] }), sec("Middle"), sec("Z", { table: { headers: ["h"], rows: [["c"]] } }), sec("Fourth")] });
    const layout = buildAnswerLayout(response);
    expect(layout.sections.map((s) => s.section)).toEqual(response.sections); // the very same sections
    expect(layout.title).toBe("Title");
    expect(layout.summary).toBe("Key takeaway [1].");
  });

  it("labels a tab with the model's own short tab, else the heading", () => {
    const layout = buildAnswerLayout(base({ sections: [sec("Indications and Administration", { tab: " Use & Dosing " }), sec("Adverse Reactions"), sec("C")] }));
    expect(layout.sections.map((s) => s.tab)).toEqual(["Use & Dosing", "Adverse Reactions", "C"]);
  });

  it("draws warning and critical sections as cautions, and flags a critical callout, so the tab bar can highlight red flags", () => {
    const layout = buildAnswerLayout(
      base({
        sections: [
          sec("Plain"),
          sec("Careful", { kind: "warning" }),
          sec("Urgent", { kind: "critical" }),
          sec("Plain with a critical note", { callout: { type: "critical", text: "Call for help." } }),
          sec("Plain with an info note", { callout: { type: "info", text: "Adults." } }),
        ],
      }),
    );
    expect(layout.sections.map((s) => [s.tone, s.flag])).toEqual([
      ["default", false],
      ["warning", true],
      ["critical", true],
      ["default", true],
      ["default", false],
    ]);
  });

  it("is only a notice when the documents don't establish the answer", () => {
    const layout = buildAnswerLayout(base({ found: false, summary: "Not in the documents.", sections: [] }));
    expect(layout).toMatchObject({ mode: "not-found", summary: "Not in the documents.", sections: [] });
  });

  it("knows whether an answer has a caution anywhere", () => {
    expect(hasCautions(buildAnswerLayout(base({ sections: [sec("A")] })))).toBe(false);
    expect(hasCautions(buildAnswerLayout(base({ sections: [sec("A", { kind: "warning" })] })))).toBe(true);
    expect(hasCautions(buildAnswerLayout(base({ sections: [sec("A", { callout: { type: "important", text: "Mind this." } })] })))).toBe(true);
    expect(hasCautions(buildAnswerLayout(base({ sections: [sec("A", { callout: { type: "ok", text: "Usually settles." } })] })))).toBe(false);
  });
});

describe("Copy answer: the whole page as plain text", () => {
  const ui = getLanguage("en").ui;
  const citations = [citation(1, "Hypertension.pdf", 9), citation(2, "Edema.pdf", 5)];
  const response = base({
    title: "ACE inhibitors and ARBs",
    summary: "Both are **first-line** [1].",
    sections: [
      sec("Comparison", {
        content: "Differences [1].",
        groups: [
          { label: "ACE inhibitors", bullets: ["Cough is **frequent** [1]", "Avoid in pregnancy [1]"] },
          { label: "ARBs", bullets: ["Cough is less frequent [2]"] },
        ],
      }),
      sec("Steps", { content: "", bullets: ["Check **eGFR** [1]", "Start low [2]"], numbered: true }),
      sec("Ask the patient", { content: "", bullets: ["Any cough?", "Any swelling?"], display: "questions" }),
      sec("Doses", { table: { headers: ["eGFR", "Action"], rows: [["≥ 60", "Continue"], ["30–44", "Reduce"]] }, callout: { type: "ok", text: "Usually settles in weeks." } }),
      sec("Teratogenic", { kind: "critical", content: "Contraindicated in **pregnancy** [1].", callout: { type: "quote", label: "What to say", text: "Stop and call us." } }),
    ],
    sources: [
      { documentId: "d1", documentName: "Hypertension.pdf", pageStart: 9, pageEnd: 9, citationIndexes: [1], origin: "knowledge_base", excerpt: "x" },
      { documentId: "d2", documentName: "Edema.pdf", pageStart: 5, pageEnd: 5, citationIndexes: [2], origin: "knowledge_base", excerpt: "y" },
    ],
  });
  const text = answerToText(response, buildAnswerLayout(response), response.sources, citations, ui);

  it("includes every section: comparison, steps, questions, table, callouts and cautions, in reading order", () => {
    expect(text.startsWith("ACE inhibitors and ARBs\n\nBoth are first-line.")).toBe(true);
    expect(text).toContain("1. Comparison\nDifferences.");
    expect(text).toContain("ACE inhibitors:\n- Cough is frequent\n- Avoid in pregnancy");
    expect(text).toContain("ARBs:\n- Cough is less frequent");
    expect(text).toContain("2. Steps\n1. Check eGFR\n2. Start low");
    expect(text).toContain("3. Ask the patient\n? Any cough?\n? Any swelling?");
    expect(text).toContain("4. Doses\nDoses text.\neGFR | Action\n≥ 60 | Continue\n30–44 | Reduce\nExpected: Usually settles in weeks.");
    // a caution is never lost, and says it is one
    expect(text).toContain("5. Teratogenic\nRed flag:\nTeratogenic text.".replace("Teratogenic text.", "Contraindicated in pregnancy."));
    expect(text).toContain("What to say: Stop and call us.");
    const order = ["Comparison", "Steps", "Ask the patient", "Doses", "Teratogenic"].map((t) => text.indexOf(t));
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("spells out the references and drops the display markers", () => {
    expect(text).toContain("Reference: Hypertension.pdf — Page 9; Edema.pdf — Page 5");
    expect(text).not.toMatch(/\*\*|\[\d\]/);
  });

  it("is one honest line for a not-established answer, and says so when nothing is cited", () => {
    const nf = base({ found: false, summary: "Not in the documents.", title: "Dosing in pregnancy" });
    expect(answerToText(nf, buildAnswerLayout(nf), [], [], ui)).toBe("Dosing in pregnancy\n\nNot established by your documents: Not in the documents.");
    const uncited = base({ sections: [sec("A")] });
    expect(answerToText(uncited, buildAnswerLayout(uncited), [], [], ui)).toContain("No source is cited for this answer.");
  });

  it("uses the labels of the answer's language", () => {
    const hi = getLanguage("hi").ui;
    const out = answerToText(response, buildAnswerLayout(response), response.sources, citations, hi);
    expect(out).toContain(`${hi.note.reference}: Hypertension.pdf`);
    expect(out).toContain(`${hi.callouts.critical}:`);
    expect(out).toContain(`${hi.callouts.ok}: Usually settles in weeks.`);
  });
});

describe("Listen: what is read aloud", () => {
  it("reads the comparison groups too (label, then its points), never the markers", () => {
    const response = base({
      sections: [sec("Comparison", { content: "", groups: [{ label: "ACE inhibitors", bullets: ["Cough is **frequent** [1]"] }, { label: "ARBs", bullets: ["Cough is less frequent [2]"] }] })],
    });
    const spoken = speechTextForAnswer(response, "ignored").split("\n");
    expect(spoken).toEqual(["Title.", "Key takeaway.", "Comparison.", "ACE inhibitors.", "Cough is frequent.", "ARBs.", "Cough is less frequent."]);
  });
});
