import { describe, expect, it } from "vitest";
import { hasCodeFence, splitCodeFences, withoutCodeFences } from "@/lib/code-fences";
import { cleanForSpeech, speechTextForAnswer } from "@/lib/speech-text";
import { checkTranslation } from "@/server/rag/translation";
import type { AIResponse } from "@/lib/ai-response";

// Fenced code in model text: split once, shown as a themed block, left out of Listen, and kept exactly through a translation.

const FENCE = "```";
const fenced = (code: string, lang = "") => `${FENCE}${lang}\n${code}\n${FENCE}`;

describe("splitCodeFences", () => {
  it("returns plain text untouched as a single text part", () => {
    expect(splitCodeFences("Take 500 mg twice a day.")).toEqual([{ type: "text", text: "Take 500 mg twice a day." }]);
  });

  it("splits prose, a fenced block with its language, and the prose after it, in order", () => {
    const text = `Use this formula:\n${fenced("eGFR = 142 × min(Scr/κ, 1)^α", "text")}\nThen round the result.`;
    expect(splitCodeFences(text)).toEqual([
      { type: "text", text: "Use this formula:" },
      { type: "code", code: "eGFR = 142 × min(Scr/κ, 1)^α", language: "text" },
      { type: "text", text: "Then round the result." },
    ]);
  });

  it("keeps the indentation and blank lines inside the code", () => {
    const code = "if (x) {\n\n  run();\n}";
    const parts = splitCodeFences(fenced(code, "js"));
    expect(parts).toEqual([{ type: "code", code, language: "js" }]);
  });

  it("handles several blocks and a block without a language", () => {
    const text = `${fenced("one")}\nbetween\n${fenced("two", "sql")}`;
    expect(splitCodeFences(text)).toEqual([
      { type: "code", code: "one", language: "" },
      { type: "text", text: "between" },
      { type: "code", code: "two", language: "sql" },
    ]);
  });

  it("never swallows an unclosed fence: it stays as plain text", () => {
    const text = `Before\n${FENCE}js\nconst a = 1;\nand the answer just stops`;
    const parts = splitCodeFences(text);
    expect(parts).toEqual([{ type: "text", text }]);
    expect(parts.some((p) => p.type === "code")).toBe(false);
  });

  it("does not treat inline backticks as a fence", () => {
    expect(splitCodeFences("Run `kubectl get pods` now.")).toEqual([{ type: "text", text: "Run `kubectl get pods` now." }]);
  });

  it("detects a fence cheaply", () => {
    expect(hasCodeFence("a `b` c")).toBe(false);
    expect(hasCodeFence(fenced("x"))).toBe(true);
  });
});

describe("withoutCodeFences and Listen", () => {
  it("removes the code and keeps the prose, with an optional stand-in", () => {
    const text = `Before\n${fenced("secret = 1")}\nAfter`;
    expect(withoutCodeFences(text)).toBe("Before\nAfter");
    expect(withoutCodeFences(text, "[code]")).toBe("Before\n[code]\nAfter");
    expect(withoutCodeFences("no code")).toBe("no code");
  });

  it("does not read a block of code aloud", () => {
    const spoken = cleanForSpeech(`Dose [1]\n${fenced("dose = weight * 0.5")}\n**Stop** if unwell.`);
    expect(spoken).not.toContain("dose = weight");
    expect(spoken).toContain("Dose");
    expect(spoken).toContain("Stop if unwell.");
  });

  it("leaves code out of the speech of a structured answer too", () => {
    const answer: AIResponse = {
      found: true,
      title: "Formula",
      summary: "How to calculate it.",
      sections: [{ title: "Calculation", kind: "info", content: `Use:\n${fenced("x = y + 1")}\nThen check.`, citations: [] }],
      sources: [],
      language: "en",
    };
    const spoken = speechTextForAnswer(answer, "");
    expect(spoken).toContain("Use:");
    expect(spoken).toContain("Then check.");
    expect(spoken).not.toContain("x = y + 1");
  });
});

describe("a translation must keep code blocks exactly", () => {
  const original = [`Run this:\n${fenced("SELECT * FROM t;", "sql")}\nThen wait 5 minutes.`];

  it("accepts a translation whose code block is identical", () => {
    const translated = [`यह चलाएँ:\n${fenced("SELECT * FROM t;", "sql")}\nफिर 5 मिनट प्रतीक्षा करें।`];
    expect(checkTranslation(original, translated).ok).toBe(true);
  });

  it("rejects a translation that translated, changed or dropped the code", () => {
    const changed = [`यह चलाएँ:\n${fenced("चुनें * से t;", "sql")}\nफिर 5 मिनट प्रतीक्षा करें।`];
    const r = checkTranslation(original, changed);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("code blocks");

    const dropped = ["यह चलाएँ। फिर 5 मिनट प्रतीक्षा करें।"];
    expect(checkTranslation(original, dropped).ok).toBe(false);
  });
});
