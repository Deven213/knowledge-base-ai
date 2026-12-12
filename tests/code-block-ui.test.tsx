// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AIResponse } from "@/lib/ai-response";
import type { MessageDTO } from "@/lib/types";

const apiMock = vi.hoisted(() => ({ setMessageLanguage: vi.fn(), speech: vi.fn() }));
vi.mock("@/lib/api", () => ({ api: apiMock }));

import { Markdown } from "@/components/chat/Markdown";
import { StructuredAIResponse } from "@/components/chat/answer/StructuredAIResponse";

// Code in an answer is shown as its own themed block (never as running text), in the structured page and in the plain-text fallback.

const FENCE = "```";
const code = "eGFR = 142 × min(Scr/κ, 1)^α\nif (eGFR < 30) stop();";

const answer = (): AIResponse => ({
  found: true,
  title: "Estimating kidney function",
  summary: "Use the formula below [1].",
  sections: [{ title: "Formula", kind: "info", content: `Calculate it like this [1]:\n${FENCE}text\n${code}\n${FENCE}\nThen read the **result**.`, citations: [1] }],
  sources: [{ documentId: "d1", documentName: "Renal.pdf", pageStart: 2, pageEnd: 2, citationIndexes: [1], origin: "knowledge_base", excerpt: "x" }],
  language: "en",
});

const message = (): MessageDTO => ({
  id: "m1",
  role: "assistant",
  content: "Plain text [1].",
  citations: [{ index: 1, source: "knowledge_base", documentId: "d1", filename: "Renal.pdf", pageStart: 2, pageEnd: 2, excerpt: "x", score: 0.8, cited: true }],
  attachments: [],
  structured: answer(),
  language: "en",
  provider: "openai",
  model: "gpt-test",
  noContext: false,
  createdAt: "2026-10-14T10:00:00.000Z",
});

afterEach(cleanup);

describe("code blocks in the answer", () => {
  it("renders a fenced block in a section as a focusable code block with its language, and keeps the prose around it", () => {
    render(<StructuredAIResponse message={message()} onMessageUpdate={vi.fn()} />);
    const card = screen.getByRole("region", { name: "Formula" });
    const pre = card.querySelector("pre.kb-code") as HTMLElement;
    expect(pre).toBeTruthy();
    expect(pre.textContent).toBe(code); // exactly as written, no fence characters
    expect(pre.getAttribute("tabindex")).toBe("0"); // can be scrolled with the keyboard
    expect(pre.getAttribute("aria-label")).toBe("text code");
    expect(within(card).getByText("text")).toBeTruthy(); // the language caption
    expect(card.textContent).toContain("Calculate it like this");
    expect(card.textContent).toContain("Then read the");
    expect(card.textContent).not.toContain(FENCE);
    expect(card.querySelector("strong")?.textContent).toBe("result"); // emphasis after the block still works
  });

  it("uses theme tokens only (no fixed colours) for the code block", () => {
    render(<StructuredAIResponse message={message()} onMessageUpdate={vi.fn()} />);
    const pre = document.querySelector("pre.kb-code") as HTMLElement;
    expect(pre.getAttribute("style")).toBeNull();
    expect(pre.className).not.toMatch(/(?:bg|text|border)-(?:slate|gray|white|black)/);
  });

  it("renders a block in the plain-text fallback as well", () => {
    const { container } = render(<Markdown text={`Run:\n${FENCE}bash\nnpm test\n${FENCE}\nDone.`} maxCitation={0} onCite={vi.fn()} />);
    const pre = container.querySelector("pre.kb-code")!;
    expect(pre.textContent).toBe("npm test");
    expect(container.textContent).toContain("Run:");
    expect(container.textContent).toContain("Done.");
    expect(container.textContent).not.toContain(FENCE);
  });

  it("shows an unclosed fence as text instead of hiding the rest of the answer", () => {
    const { container } = render(<Markdown text={`Start\n${FENCE}js\nconst a = 1;\nand then it stops`} maxCitation={0} onCite={vi.fn()} />);
    expect(container.querySelector("pre.kb-code")).toBeNull();
    expect(container.textContent).toContain("and then it stops");
  });
});
