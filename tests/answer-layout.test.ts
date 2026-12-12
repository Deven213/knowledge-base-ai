import { describe, expect, it } from "vitest";
import { parseAIResponse } from "@/lib/ai-response";
import { LANGUAGES } from "@/lib/languages";
import { buildSystemPrompt } from "@/server/rag/prompt";
import { normalizeModelAnswer, RESPONSE_JSON_SCHEMA, structuredToText } from "@/server/rag/structured";

// The counselling-style answer card: tabs, section kinds, lists, tables and callouts come from the
// model's structured output, normalized strictly. Content is never invented by the app.

const section = (over: Record<string, unknown> = {}) => ({
  title: "Most common adverse reactions",
  tab: "Side effects",
  kind: "info",
  content: "Diarrhea and nausea are the most common [1].",
  bullets: [],
  numbered: false,
  display: "list",
  groups: [],
  table: { headers: [], rows: [] },
  callout: { type: "none", label: "", text: "" },
  citations: [1],
  ...over,
});

describe("layout fields in the provider schema", () => {
  it("requires every field (OpenAI strict mode) and offers the callout types, list displays and comparison groups", () => {
    const item = RESPONSE_JSON_SCHEMA.properties.sections.items;
    expect(item.required).toEqual(["title", "tab", "kind", "content", "bullets", "numbered", "display", "groups", "table", "callout", "citations"]);
    expect(item.properties.callout.properties.type.enum).toEqual(["none", "info", "ok", "important", "warning", "critical", "quote"]);
    expect(item.properties.kind.enum).toEqual(["info", "instruction", "warning", "critical"]);
    expect(item.properties.display.enum).toEqual(["list", "questions"]);
    expect(item.properties.groups.type).toBe("array");
    // every property of a nested object is required too (strict structured output)
    expect(item.properties.groups.items.required).toEqual(["label", "bullets"]);
  });

  it("tells the model to choose the shape from the question: facts short, comparisons as groups, values as tables", () => {
    const prompt = buildSystemPrompt({ structured: true, languageName: "English" });
    expect(prompt).toMatch(/Choose the shape of the answer from the question/);
    expect(prompt).toMatch(/"groups"/);
    expect(prompt).toMatch(/a table, not bullets/);
    expect(prompt).toMatch(/a section that restates the summary is not allowed/);
    expect(prompt).toMatch(/"questions"/);
    expect(prompt).toMatch(/"ok"/);
  });

  it("tells the model to choose tabs from the sources and never invent warnings", () => {
    const prompt = buildSystemPrompt({ structured: true, languageName: "English" });
    expect(prompt).toMatch(/never from a fixed list/);
    expect(prompt).toMatch(/Never invent warnings, doses, contraindications, red flags or advice/);
    expect(prompt).toMatch(/"critical" only for urgent/);
    expect(buildSystemPrompt({ structured: true, languageName: "Hindi" })).toMatch(/section titles, tabs, content/);
  });
});

describe("normalizing layout fields", () => {
  it("keeps tab, kind, numbered steps, tables and labelled callouts", () => {
    const out = normalizeModelAnswer(
      {
        found: true,
        title: "Adverse reactions",
        summary: "",
        sections: [
          section({
            kind: "instruction",
            bullets: ["Start with a low dose [1]", "Increase slowly [1]"],
            numbered: true,
            table: { headers: ["Group", "Dose"], rows: [["Adults", "500 mg"], ["Children"]] },
            callout: { type: "quote", label: "What to say", text: "Take it with food." },
          }),
          section({ tab: "Red flags", kind: "critical", callout: { type: "critical", label: "", text: "Seek urgent help if …" } }),
        ],
      },
      3,
      "not found",
    )!;
    expect(out.sections[0]).toMatchObject({
      tab: "Side effects",
      kind: "instruction",
      numbered: true,
      table: { headers: ["Group", "Dose"], rows: [["Adults", "500 mg"], ["Children", ""]] },
      callout: { type: "quote", label: "What to say", text: "Take it with food." },
    });
    expect(out.sections[1]).toMatchObject({ tab: "Red flags", kind: "critical", callout: { type: "critical", text: "Seek urgent help if …" } });
    expect(out.sections[1]!.callout).not.toHaveProperty("label"); // "" = use the default label
    expect(parseAIResponse({ ...out, sources: [], language: "en" })).not.toBeNull();
  });

  it("drops empty or invalid layout values instead of guessing", () => {
    const out = normalizeModelAnswer(
      { found: true, title: "t", sections: [section({ tab: "  ", kind: "emergency", numbered: true, bullets: ["only one"], callout: { type: "shout", text: "x" } })] },
      1,
      "nf",
    )!;
    const s = out.sections[0]!;
    expect(s).not.toHaveProperty("tab");
    expect(s).not.toHaveProperty("kind"); // unknown kind → normal information
    expect(s).not.toHaveProperty("numbered"); // a single bullet is not a list of steps
    expect(s).not.toHaveProperty("table"); // empty headers/rows
    expect(s.callout).toBeUndefined();
  });

  it("keeps 2 to 4 comparison groups, each with its label and points, and the reading order", () => {
    const out = normalizeModelAnswer(
      {
        found: true,
        title: "Comparison",
        sections: [
          section({
            groups: [
              { label: "Thiazides", bullets: ["Useful if clearance is above 50 [1]", "Hyponatraemia [1]"] },
              { label: "ACE inhibitors", bullets: ["First line in diabetes [1]"] },
              { label: "ARBs", bullets: ["Cough is less frequent [1]"] },
            ],
          }),
        ],
      },
      1,
      "nf",
    )!;
    expect(out.sections[0]!.groups).toEqual([
      { label: "Thiazides", bullets: ["Useful if clearance is above 50 [1]", "Hyponatraemia [1]"] },
      { label: "ACE inhibitors", bullets: ["First line in diabetes [1]"] },
      { label: "ARBs", bullets: ["Cough is less frequent [1]"] },
    ]);
    expect(parseAIResponse({ ...out, sources: [], language: "en" })).not.toBeNull();
  });

  it("one usable group is not a comparison: its points stay as the section's own bullets, nothing is lost", () => {
    const out = normalizeModelAnswer(
      {
        found: true,
        title: "t",
        sections: [
          section({
            bullets: ["first"],
            groups: [
              { label: "Only one", bullets: ["kept as a bullet"] },
              { label: "", bullets: ["no label, dropped"] },
              { label: "No points", bullets: [] },
            ],
          }),
        ],
      },
      1,
      "nf",
    )!;
    const s = out.sections[0]!;
    expect(s).not.toHaveProperty("groups");
    expect(s.bullets).toEqual(["first", "kept as a bullet"]);
  });

  it("caps groups at four, each at twelve points", () => {
    const groups = Array.from({ length: 6 }, (_, i) => ({ label: `G${i}`, bullets: Array.from({ length: 15 }, (_, j) => `b${j}`) }));
    const s = normalizeModelAnswer({ found: true, title: "t", sections: [section({ groups })] }, 1, "nf")!.sections[0]!;
    expect(s.groups).toHaveLength(4);
    expect(s.groups!.every((g) => g.bullets.length === 12)).toBe(true);
  });

  it("writes source markers and numbers with Western digits, so a marker like [૨] (seen from a real model answering in Gujarati) still links to its source", () => {
    const out = normalizeModelAnswer(
      {
        found: true,
        title: "મેટફોર્મિન",
        summary: "ઝાડા [૨] અને ઉબકા [१, ३] છે; ૩૨% કેસોમાં.",
        sections: [section({ content: "દર્દી [૧]", bullets: ["ઝાડા [૨]"], groups: [{ label: "A", bullets: ["x [૨]"] }, { label: "B", bullets: ["y [૧]"] }], table: { headers: ["h"], rows: [["૩૦–૪૪"]] } })],
      },
      3,
      "nf",
    )!;
    expect(out.summary).toBe("ઝાડા [2] અને ઉબકા [1, 3] છે; 32% કેસોમાં.");
    const s = out.sections[0]!;
    expect(s.content).toBe("દર્દી [1]");
    expect(s.bullets).toEqual(["ઝાડા [2]"]);
    expect(s.groups!.map((g) => g.bullets[0])).toEqual(["x [2]", "y [1]"]);
    expect(s.table!.rows).toEqual([["30–44"]]);
    expect(structuredToText(out)).toMatch(/\[2\]/); // the citation finder reads it
    expect(buildSystemPrompt({ structured: true, languageName: "Gujarati" })).toMatch(/Western digits \(0-9\)/);
  });

  it("dresses a list as questions only when every point is a question (a list of tasks stays ordinary points)", () => {
    const display = (bullets: string[]) =>
      normalizeModelAnswer({ found: true, title: "t", sections: [section({ display: "questions", bullets })] }, 3, "nf")!.sections[0]!.display;
    expect(display(["Any dry cough?", "Any facial swelling?"])).toBe("questions");
    expect(display(["Is the cough **dry**? [1]", "Any swelling or “tightness”?”", "Does it ease with food ? [2, 3]"])).toBe("questions"); // markers, bold and quotes don't count
    expect(display(["Monitor fasting glucose [1]", "Monitor renal function annually"])).toBeUndefined(); // tasks, not questions
    expect(display(["Any dry cough?", "Monitor renal function"])).toBeUndefined(); // one statement among questions is enough to refuse
    expect(display(["क्या खांसी सूखी है?", "क्या सूजन है？"])).toBe("questions"); // any language, and the full-width mark
  });

  it("keeps the questions display only on a section that has points, and the new 'ok' box", () => {
    const out = normalizeModelAnswer(
      {
        found: true,
        title: "t",
        sections: [
          section({ display: "questions", bullets: ["Ask about X?", "Ask about Y?"], callout: { type: "ok", label: "", text: "This usually settles in a few weeks." } }),
          section({ display: "questions", bullets: [] }),
          section({ display: "banner", bullets: ["a", "b"] }),
        ],
      },
      1,
      "nf",
    )!;
    expect(out.sections[0]).toMatchObject({ display: "questions", callout: { type: "ok", text: "This usually settles in a few weeks." } });
    expect(out.sections[1]).not.toHaveProperty("display");
    expect(out.sections[2]).not.toHaveProperty("display"); // an unknown display is ignored, never guessed
  });

  it("older stored answers (no tab/kind/table/groups/display) still validate", () => {
    const old = { found: true, title: "t", sections: [{ title: "s", content: "c", citations: [1] }], sources: [], language: "en" };
    expect(parseAIResponse(old)).not.toBeNull();
    expect(parseAIResponse({ ...old, sections: [{ title: "s", callout: { type: "warning", text: "w" } }] })).not.toBeNull();
  });

  it("plain-text version includes steps, table rows and callout labels", () => {
    const text = structuredToText({
      found: true,
      title: "T",
      sections: [
        {
          title: "Steps",
          bullets: ["a", "b"],
          numbered: true,
          table: { headers: ["H1", "H2"], rows: [["x", "y"]] },
          callout: { type: "quote", label: "What to say", text: "Hello" },
          citations: [1],
        },
      ],
    });
    expect(text).toContain("1. a\n2. b");
    expect(text).toContain("H1 | H2\nx | y");
    expect(text).toContain("WHAT TO SAY: Hello");
  });

  it("plain-text version lists each comparison group under its label", () => {
    const text = structuredToText({
      found: true,
      title: "T",
      sections: [{ title: "Comparison", groups: [{ label: "ACE inhibitors", bullets: ["cough [1]"] }, { label: "ARBs", bullets: ["less cough [2]"] }], citations: [1, 2] }],
    });
    expect(text).toContain("ACE inhibitors:\n- cough [1]");
    expect(text).toContain("ARBs:\n- less cough [2]");
  });
});

describe("fixed card labels per language", () => {
  it("every language has a short switch label and translated card labels", () => {
    for (const l of LANGUAGES) {
      expect(l.shortLabel).toBeTruthy();
      expect(Object.values(l.ui.callouts).every(Boolean)).toBe(true);
      expect(l.ui.overview && l.ui.sources && l.ui.source).toBeTruthy();
    }
    expect(LANGUAGES.map((l) => l.shortLabel)).toEqual(["EN", "हिं", "ગુજ"]); // the compact switch of the reference pages
    for (const l of LANGUAGES) expect(Object.values(l.ui.note).every(Boolean)).toBe(true);
  });
});
