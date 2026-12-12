// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AIResponse } from "@/lib/ai-response";
import type { CitationDTO, MessageDTO } from "@/lib/types";

const apiMock = vi.hoisted(() => ({ setMessageLanguage: vi.fn(), speech: vi.fn() }));
vi.mock("@/lib/api", () => ({ api: apiMock }));

import { InlineText } from "@/components/chat/Markdown";
import { AssistantBubble, FailedAssistantBubble, PendingAssistantBubble } from "@/components/chat/MessageBubble";
import { StructuredAIResponse } from "@/components/chat/answer/StructuredAIResponse";

// The answer page: the design of the two approved reference pages (navy title bar with language switch and section tabs, a key
// takeaway, numbered section cards, comparison cards, tables, red cautions, quotes, references) built from a real structured answer.

const citation = (index: number, over: Partial<CitationDTO> = {}): CitationDTO => ({
  index,
  source: "knowledge_base",
  documentId: `d${index}`,
  filename: "Metformin.pdf",
  pageStart: index === 1 ? 6 : 9,
  pageEnd: index === 1 ? 6 : 9,
  excerpt: index === 1 ? "Metformin is contraindicated when eGFR is below 30 mL/min/1.73 m²." : "Withhold metformin before iodinated contrast media.",
  score: 0.81,
  cited: true,
  ...over,
});

/** A guide: three sections (points, a caution, a table with a note) and a takeaway. */
const guide = (over: Partial<AIResponse> = {}): AIResponse => ({
  found: true,
  title: "Metformin in renal impairment",
  summary: "Avoid **metformin** when **eGFR is below 30 mL/min/1.73 m²** [1].",
  sections: [
    { title: "Key points", tab: "Use", kind: "info", bullets: ["**Contraindicated** if **eGFR < 30** [1]", "Review the dose if **eGFR 30–44** [1]", "Stop **before iodinated contrast** [2]"], citations: [1, 2] },
    { title: "Lactic acidosis", tab: "Red flags", kind: "warning", content: "Withhold during acute illness with **dehydration** [1].", citations: [1] },
    {
      title: "Monitoring schedule",
      tab: "Monitoring",
      kind: "info",
      content: "Check eGFR yearly; every 3–6 months if at risk.",
      table: { headers: ["eGFR", "Action"], rows: [["≥ 60", "Continue"], ["30–44", "Reduce dose"]] },
      callout: { type: "info", text: "Applies to adults." },
      citations: [2],
    },
  ],
  sources: [
    { documentId: "d1", documentName: "Metformin.pdf", pageStart: 6, pageEnd: 6, citationIndexes: [1], origin: "knowledge_base", excerpt: "x" },
    { documentId: "d2", documentName: "Metformin.pdf", pageStart: 9, pageEnd: 9, citationIndexes: [2], origin: "knowledge_base", excerpt: "y" },
  ],
  language: "en",
  ...over,
});

const message = (structured: AIResponse | null, over: Partial<MessageDTO> = {}): MessageDTO => ({
  id: "m1",
  role: "assistant",
  content: "Plain text of the answer [1].",
  citations: [citation(1), citation(2)],
  attachments: [],
  structured,
  language: "en",
  provider: "openai",
  model: "gpt-test",
  noContext: false,
  createdAt: "2026-10-14T10:00:00.000Z",
  ...over,
});

const show = (m: MessageDTO) => render(<StructuredAIResponse message={m} onMessageUpdate={vi.fn()} />);
const details = () => document.getElementById("resp-m1-details")!;
const toggle = () => screen.getByRole("button", { name: /^(Source passages|Hide source passages)/ });
const card = (title: string) => screen.getByRole("region", { name: title });

let clipboard: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollIntoView = vi.fn();
  clipboard = vi.fn(async () => undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText: clipboard }, configurable: true });
});
afterEach(cleanup);

describe("a longer answer (guide)", () => {
  it("has the navy title bar with the answer's title and the language switch, the key takeaway, then one numbered card per section", () => {
    const { container } = show(message(guide()));

    const title = screen.getByRole("heading", { level: 3, name: "Metformin in renal impairment" });
    const bar = title.closest("header")!;
    expect(bar.className).toMatch(/bg-ans-navy/);
    expect(bar.className).toMatch(/border-ans-orange/);
    expect(within(bar).getAllByRole("radio")).toHaveLength(3); // EN / हिं / ગુજ

    const takeaway = screen.getByRole("region", { name: "Overview" });
    expect(within(takeaway).getByText(/Avoid/, { selector: "p" })).toBeTruthy();

    const headings = screen.getAllByRole("heading", { level: 4 }).map((h) => h.textContent);
    expect(headings).toEqual(["1Key points", "2Lactic acidosis", "3Monitoring schedule", "Reference"]);
    // takeaway, sections, reference: in the order a clinician reads them
    const order = [takeaway, card("Key points"), card("Lactic acidosis"), card("Monitoring schedule"), card("Reference")];
    for (let i = 1; i < order.length; i++) expect(order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.querySelector("article")!.getAttribute("data-answer-mode")).toBe("guide");
  });

  it("offers the model's own short tabs, highlights the red-flag one, and a tab jumps to its card", () => {
    show(message(guide()));
    const tabs = within(screen.getByRole("navigation", { name: "Sections" })).getAllByRole("button");
    expect(tabs.map((t) => t.textContent)).toEqual(["Use", "Red flags", "Monitoring"]);
    expect(tabs.map((t) => t.getAttribute("data-flag"))).toEqual([null, "true", null]);

    fireEvent.click(tabs[2]!);
    const target = document.getElementById("resp-m1-s2")!;
    expect(target.textContent).toContain("Monitoring schedule");
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith(expect.objectContaining({ block: "start" }));
    expect((Element.prototype.scrollIntoView as ReturnType<typeof vi.fn>).mock.contexts.at(-1)).toBe(target);
  });

  it("shows every section in full and never hides a caution: nothing sits behind 'More details'", () => {
    show(message(guide()));
    expect(screen.queryByRole("button", { name: /More details|Hide details/ })).toBeNull();
    expect(screen.getByText(/Contraindicated/)).toBeTruthy();
    expect(screen.getByText(/Withhold during acute illness/)).toBeTruthy();
    expect(screen.getByRole("table")).toBeTruthy();
    expect(document.body.querySelector("[hidden] table, [hidden] [role=note]")).toBeNull();
  });

  it("draws a warning as a red box labelled in words (not by colour alone) inside its card", () => {
    show(message(guide()));
    const warning = within(card("Lactic acidosis")).getByRole("note", { name: "Warning" });
    expect(warning.className).toMatch(/bg-ans-danger-lt/);
    expect(within(warning).getByText("Warning")).toBeTruthy();
    expect(within(warning).getByText(/Withhold during acute illness/)).toBeTruthy();
  });

  it("renders a table with real column headers, and the note under it", () => {
    show(message(guide()));
    const table = within(card("Monitoring schedule")).getByRole("table");
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["eGFR", "Action"]);
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(within(card("Monitoring schedule")).getByText("Applies to adults.")).toBeTruthy();
  });
});

describe("a short answer (brief)", () => {
  const brief = guide({ sections: [guide().sections[0]!] });

  it("is the same page without a tab bar or numbers", () => {
    const { container } = show(message(brief));
    expect(container.querySelector("article")!.getAttribute("data-answer-mode")).toBe("brief");
    expect(screen.queryByRole("navigation", { name: "Sections" })).toBeNull();
    expect(screen.getAllByRole("heading", { level: 4 }).map((h) => h.textContent)).toEqual(["Key points", "Reference"]);
  });

  it("shows nothing but the takeaway when the model gave no sections", () => {
    show(message(guide({ sections: [] })));
    expect(screen.getByRole("region", { name: "Overview" })).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 4 }).map((h) => h.textContent)).toEqual(["Reference"]);
  });
});

describe("the layouts the model can choose", () => {
  it("comparison: one card per thing compared, side by side from tablet width, stacked on a phone", () => {
    const comparison = guide({
      summary: "Both classes are first line [1].",
      sections: [
        {
          title: "Comparison of agents",
          groups: [
            { label: "ACE inhibitors", bullets: ["Associated with a frequent cough [1]", "Avoid in pregnancy [2]"] },
            { label: "ARBs", bullets: ["Cough is less frequent [2]"] },
            { label: "Thiazides", bullets: ["Hyponatraemia is more common [1]"] },
          ],
          citations: [1, 2],
        },
      ],
    });
    show(message(comparison));
    const labels = screen.getAllByRole("heading", { level: 5 });
    expect(labels.map((h) => h.textContent)).toEqual(["ACE inhibitors", "ARBs", "Thiazides"]);
    const list = labels[0]!.closest("ul[class*=grid]")!;
    expect(list.className).toMatch(/grid-cols-1/);
    expect(list.className).toMatch(/sm:grid-cols-2/);
    expect(list.className).toMatch(/lg:grid-cols-3/);
    expect(within(labels[0]!.parentElement!).getAllByRole("listitem")).toHaveLength(2); // its own points only
  });

  it("steps: a numbered list, each step with its own number and all of them shown", () => {
    const steps = guide({ sections: [{ title: "Treatment", numbered: true, bullets: ["Check glucose", "Give **15 g** of fast sugar", "Wait 15 minutes", "Recheck"], citations: [1] }] });
    show(message(steps));
    const list = within(card("Treatment")).getByRole("list");
    expect(list.tagName).toBe("OL");
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["1Check glucose", "2Give 15 g of fast sugar", "3Wait 15 minutes", "4Recheck"]);
  });

  it("questions: one row per question, each marked with a question mark", () => {
    const questions = guide({ sections: [{ title: "Ask the patient", display: "questions", bullets: ["Any dry cough?", "Any facial swelling?"], citations: [1] }] });
    show(message(questions));
    const items = within(card("Ask the patient")).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual(["?Any dry cough?", "?Any facial swelling?"]);
  });

  it("callouts: 'ok' is a green box, a quote is the orange serif-italic box in Latin scripts, a critical one is a strong red box", () => {
    const callouts = guide({
      sections: [
        {
          title: "Counselling",
          content: "Advice [1].",
          callout: { type: "quote", label: "What to say", text: "Take it with food." },
          citations: [1],
        },
        { title: "Expectation", content: "Usually mild [1].", callout: { type: "ok", text: "This usually settles in a few weeks." }, citations: [1] },
        { title: "Emergency", kind: "critical", content: "Seek help now [1].", citations: [1] },
      ],
    });
    const { container } = show(message(callouts));
    expect(within(card("Counselling")).getByText(/Take it with food/).className).toMatch(/kb-quote/);
    expect(container.querySelector("figure")!.className).toMatch(/bg-ans-orange-lt/);
    const ok = within(card("Expectation")).getByRole("note", { name: "Expected" });
    expect(ok.className).toMatch(/bg-ans-ok-lt/);
    const critical = within(card("Emergency")).getByRole("note", { name: "Red flag" });
    expect(critical.className).toMatch(/border-l-4/);
  });
});

describe("references and citations stay clickable", () => {
  it("lists each source as a chip with document and page, always visible", () => {
    show(message(guide()));
    const reference = card("Reference");
    expect(reference.closest("[hidden]")).toBeNull();
    expect(within(reference).getAllByRole("button", { name: /Page/ }).map((c) => c.textContent)).toEqual(["Metformin.pdf — Page 6", "Metformin.pdf — Page 9"]);
  });

  it("a reference chip opens the source passages at that passage and highlights it", async () => {
    show(message(guide()));
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(details().hidden).toBe(true);

    fireEvent.click(within(card("Reference")).getByRole("button", { name: /Page 9/ }));

    expect(details().hidden).toBe(false);
    expect(document.getElementById("src-m1-2")!.className).toMatch(/border-ans-orange/);
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalled());
  });

  it("an inline [n] marker in the takeaway opens the same passage, labelled with its page", () => {
    show(message(guide()));
    const marker = within(screen.getByRole("region", { name: "Overview" })).getByRole("button", { name: /Source 1: Metformin.pdf — Page 6/ });
    expect(marker.textContent).toBe("p. 6");

    fireEvent.click(marker);

    expect(details().hidden).toBe(false);
    expect(document.getElementById("src-m1-1")!.className).toMatch(/border-ans-orange/);
  });

  it("each section also shows the sources it was written from", () => {
    show(message(guide()));
    const chips = within(card("Key points")).getAllByRole("button").map((c) => c.textContent).filter((label) => label?.startsWith("Metformin.pdf"));
    expect(chips).toEqual(["Metformin.pdf — Page 6", "Metformin.pdf — Page 9"]);
  });

  it("shows the whole passage list with page, cited marker and similarity when opened, and hides it again", () => {
    show(message(guide()));
    fireEvent.click(toggle());
    const passage = document.getElementById("src-m1-1")!;
    expect(within(passage).getByText("Page 6")).toBeTruthy();
    expect(passage.textContent).toMatch(/cited · 0\.81/);
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(toggle());
    expect(details().hidden).toBe(true);
  });
});

describe("source-backed or not", () => {
  it("an answer that cites nothing says so instead of looking source-backed", () => {
    show(message(guide({ sources: [] }), { citations: [] }));
    expect(screen.queryByRole("region", { name: "Reference" })).toBeNull();
    expect(screen.getByText(/No source is cited for this answer/)).toBeTruthy();
  });

  it("an answer the documents don't establish is shown as such, in a neutral notice with no sections", () => {
    const { container } = show(message({ found: false, title: "Dosing in pregnancy", summary: "I couldn't find this information in the available documents.", sections: [], sources: [], language: "en" }, { citations: [] }));

    const note = screen.getByRole("note");
    expect(within(note).getByText("Not established by your documents")).toBeTruthy();
    expect(within(note).getByText(/couldn't find this information/)).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Sections" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Reference" })).toBeNull();
    expect(screen.queryByText(/No source is cited/)).toBeNull(); // nothing to cite is not a missing citation
    expect(container.querySelector("article")!.getAttribute("data-answer-mode")).toBe("not-found");
  });

  it("a plain-text answer (older or unstructured) keeps its text, with its references, in the same page", () => {
    show(message(null, { content: "Metformin is **contraindicated** below eGFR 30 [1].\n- Stop before contrast [2]" }));
    expect(screen.getByText("contraindicated").tagName).toBe("STRONG");
    expect(screen.getByText(/Stop before contrast/)).toBeTruthy();
    expect(within(card("Reference")).getAllByRole("button", { name: /Page/ })).toHaveLength(2);
    expect(screen.queryByRole("region", { name: "Overview" })).toBeNull();
  });

  it("a plain 'nothing found' message is shown the same way as a structured one", () => {
    show(message(null, { noContext: true, content: "I couldn't find this information in the available documents.", citations: [] }));
    expect(within(screen.getByRole("note")).getByText("Not established by your documents")).toBeTruthy();
  });

  it("an answer saved before the redesign (no tabs, kinds, groups or displays) still shows in full", () => {
    const old: AIResponse = {
      found: true,
      title: "Old answer",
      summary: "Summary [1].",
      sections: [{ title: "One", content: "Text [1].", citations: [1] }, { title: "Two", bullets: ["a", "b"], citations: [2] }],
      sources: guide().sources,
      language: "en",
    };
    show(message(old));
    expect(screen.getAllByRole("heading", { level: 4 }).map((h) => h.textContent)).toEqual(["One", "Two", "Reference"]);
    expect(screen.getAllByRole("listitem")).toBeTruthy();
  });
});

describe("languages and typography", () => {
  const hindi = guide({ title: "रीनल कमी में मेटफॉर्मिन", summary: "eGFR 30 से कम होने पर मेटफॉर्मिन से बचें [1]।", language: "hi" });

  it("uses the labels of the response language", () => {
    show(message(hindi, { language: "hi" }));
    expect(screen.getByRole("region", { name: "सारांश" })).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "विभाग" })).toBeTruthy();
    expect(card("संदर्भ")).toBeTruthy();
    expect(screen.getByRole("button", { name: /स्रोत अंश/ })).toBeTruthy();
    expect(within(card("Lactic acidosis")).getByRole("note", { name: "चेतावनी" })).toBeTruthy();
  });

  it("the content carries the response language, for the right font and for screen readers", () => {
    show(message(hindi, { language: "hi" }));
    expect(screen.getByRole("region", { name: "सारांश" }).closest("[lang]")!.getAttribute("lang")).toBe("hi");
    expect(screen.getByRole("heading", { level: 3 }).getAttribute("lang")).toBe("hi");
  });

  it("the answer fonts of the reference pages are set up, with Devanagari and Gujarati variants", () => {
    const css = fs.readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");
    expect(css).toMatch(/\.kb-answer/);
    expect(css).toMatch(/:lang\(hi\)/);
    expect(css).toMatch(/:lang\(gu\)/);
    expect(css).toMatch(/--font-noto-sans-deva/);
    expect(css).toMatch(/--font-noto-sans-guj/);
    const layout = fs.readFileSync(path.join(process.cwd(), "src/app/layout.tsx"), "utf8");
    for (const font of ["IBM_Plex_Sans", "IBM_Plex_Serif", "Noto_Sans_Devanagari", "Noto_Sans_Gujarati"]) expect(layout).toContain(font);
  });

  it("keeps the spaced-out small headings normal in Devanagari and Gujarati (letter-spacing breaks their joined letters)", () => {
    const css = fs.readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");
    expect(css).toMatch(/:lang\(hi\) \.tracking-wide,\s*:lang\(gu\) \.tracking-wide\s*\{\s*letter-spacing: normal;/);
  });

  it("changing the response language still goes through the same switch, updating this message in place", async () => {
    const updated = message(hindi, { language: "hi" });
    apiMock.setMessageLanguage.mockResolvedValue(updated);
    const onMessageUpdate = vi.fn();
    render(<StructuredAIResponse message={message(guide())} onMessageUpdate={onMessageUpdate} onLanguageChosen={vi.fn()} />);

    expect(screen.getAllByRole("radio")).toHaveLength(3);
    fireEvent.click(screen.getByRole("radio", { name: "Hindi" }));

    await waitFor(() => expect(onMessageUpdate).toHaveBeenCalledWith(updated));
    expect(apiMock.setMessageLanguage).toHaveBeenCalledWith("m1", "hi", expect.any(AbortSignal));
  });

  it("*italic* and **bold** markdown render as emphasis and bold; stray asterisks stay as typed", () => {
    const { container } = render(<InlineText text="Use *only* with food: **500 mg** [1]; 5 * 3 * 2 stays" maxCitation={1} onCite={vi.fn()} />);
    expect(container.querySelector("em")!.textContent).toBe("only");
    expect(container.querySelector("strong")!.textContent).toBe("500 mg");
    expect(container.textContent).toContain("5 * 3 * 2 stays");
    expect(container.querySelectorAll("button")).toHaveLength(1);
  });
});

describe("copy answer", () => {
  it("copies the whole page as plain text in reading order, with the references spelled out", async () => {
    show(message(guide()));
    fireEvent.click(screen.getByRole("button", { name: "Copy answer" }));

    await waitFor(() => expect(clipboard).toHaveBeenCalledTimes(1));
    const text = clipboard.mock.calls[0]![0] as string;
    expect(text.startsWith("Metformin in renal impairment\n\nAvoid metformin when eGFR is below 30 mL/min/1.73 m².")).toBe(true);
    expect(text).toMatch(/1\. Key points\n- Contraindicated if eGFR < 30\n- Review the dose if eGFR 30–44\n- Stop before iodinated contrast/);
    expect(text).toMatch(/2\. Lactic acidosis\nWarning:\nWithhold during acute illness with dehydration\./);
    expect(text).toMatch(/3\. Monitoring schedule\nCheck eGFR yearly; every 3–6 months if at risk\.\neGFR \| Action\n≥ 60 \| Continue\n30–44 \| Reduce dose\nNote: Applies to adults\./);
    expect(text).toContain("Reference: Metformin.pdf — Page 6; Metformin.pdf — Page 9");
    expect(text).not.toMatch(/\*\*|\[\d\]/); // display markers are gone
    expect(await screen.findByText("Copied")).toBeTruthy();
  });

  it("copies a not-established answer as one honest line, and a plain answer as its own text", async () => {
    show(message({ found: false, summary: "Not in the documents.", sections: [], sources: [], language: "en" }, { citations: [] }));
    fireEvent.click(screen.getByRole("button", { name: "Copy answer" }));
    await waitFor(() => expect(clipboard).toHaveBeenCalledWith("Not established by your documents: Not in the documents."));

    cleanup();
    show(message(null, { content: "Plain answer [1]." }));
    fireEvent.click(screen.getByRole("button", { name: "Copy answer" }));
    await waitFor(() => expect(clipboard).toHaveBeenLastCalledWith("Plain answer [1]."));
  });
});

describe("the page around the answer", () => {
  it("carries a one-line reminder to check the reference and use clinical judgment", () => {
    show(message(guide()));
    expect(screen.getByText(/AI-generated from your documents\. Check it against the reference and use clinical judgment\./)).toBeTruthy();
  });

  it("keeps the AI provider, model and time in the footer, next to Copy", () => {
    show(message(guide()));
    expect(screen.getByText(/OpenAI · gpt-test/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy answer" })).toBeTruthy();
  });

  it("is one article per answer, wide enough for comparisons, with the page background of the references", () => {
    const { container } = show(message(guide()));
    const article = container.querySelector("article")!;
    expect(article.getAttribute("aria-label")).toBe("AI response");
    expect(article.className).toMatch(/max-w-4xl/);
    expect(article.className).toMatch(/bg-ans-page/);
    expect(container.querySelectorAll("article")).toHaveLength(1);
  });

  it("does not carry the old layout: no clinical summary, key-points box, caution box or 'More details'", () => {
    const { container } = show(message(guide()));
    expect(container.textContent).not.toMatch(/Clinical summary|Important \/ Caution|More details/);
    expect(screen.queryByRole("region", { name: /Clinical summary|Important \/ Caution/ })).toBeNull();
  });

  it("shows a skeleton shaped like the page while an answer is prepared, and a plain error with Try again", () => {
    render(<PendingAssistantBubble />);
    const pending = screen.getByRole("article", { name: "AI is preparing your answer" });
    expect(pending.getAttribute("aria-busy")).toBe("true");
    expect(pending.querySelector("header")!.className).toMatch(/bg-ans-navy/);
    cleanup();

    const retry = vi.fn();
    render(<FailedAssistantBubble message="The provider is unavailable." onRetry={retry} />);
    expect(screen.getByRole("alert").textContent).toContain("The provider is unavailable.");
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(retry).toHaveBeenCalled();
  });

  it("AssistantBubble renders the same page", () => {
    render(<AssistantBubble message={message(guide())} onMessageUpdate={vi.fn()} />);
    expect(screen.getByRole("navigation", { name: "Sections" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Overview" })).toBeTruthy();
  });
});
