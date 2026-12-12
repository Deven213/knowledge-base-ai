import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The answer page has one design and two colour schemes. These tests guard the three things that keep it that way:
// every colour a component uses is a token with a light and a dark value, the dark surfaces are the reference's own palette,
// and the text/background pairs stay readable (WCAG AA, 4.5:1) in both schemes.

const root = process.cwd();
const css = fs.readFileSync(path.join(root, "src/app/globals.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** The declarations (`--name: value`) of the first block that starts with `opener`. */
function declarations(opener: string): Record<string, string> {
  const start = css.indexOf(opener);
  if (start < 0) throw new Error(`no block "${opener}" in globals.css`);
  const open = css.indexOf("{", start);
  let depth = 0;
  let end = open;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}" && --depth === 0) {
      end = i;
      break;
    }
  }
  const out: Record<string, string> = {};
  for (const m of css.slice(open + 1, end).matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[m[1]!] = m[2]!.trim();
  return out;
}

const utilities = declarations("@theme inline"); // --color-ans-X: var(--ans-X)
const light = declarations(":root {");
const dark = declarations(':root[data-theme="dark"]');
const scoped = declarations('html[data-theme="dark"]) .kb-themed'); // the chat screen's neutral scale in the dark scheme

const lightValue = (name: string) => light[`--ans-${name}`];
const darkValue = (name: string) => dark[`--ans-${name}`] ?? light[`--ans-${name}`]; // a token not overridden keeps its light value

function luminance(hex: string): number {
  const n = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

describe("answer theme tokens", () => {
  const names = Object.keys(utilities).map((k) => k.replace("--color-ans-", ""));

  it("defines every utility the components can use, each pointing at a token", () => {
    expect(names.length).toBeGreaterThan(15);
    for (const n of names) expect(utilities[`--color-ans-${n}`], n).toBe(`var(--ans-${n})`);
  });

  it("gives every token a light value, and a dark override only for a token that exists", () => {
    for (const n of names) expect(lightValue(n), `light ${n}`).toMatch(/^(#[0-9a-f]{6}|rgb\()/i);
    for (const key of Object.keys(dark)) expect(light[key], `${key} has a light value`).toBeDefined();
  });

  it("uses the reference page's own surfaces in the dark scheme", () => {
    const reference = { page: "#0b1220", card: "#121a2b", line: "#24304a", ink: "#e6ebf3", "ink-2": "#b9c3d3", "orange-lt": "#2a1d18", "danger-lt": "#2a1414", "ok-lt": "#10261d", navy: "#0f2744" };
    for (const [n, v] of Object.entries(reference)) expect(darkValue(n), n).toBe(v);
    expect(darkValue("page")).not.toBe(lightValue("page")); // and it is a real second scheme, not a copy of the first
    expect(darkValue("card")).not.toBe(lightValue("card"));
  });

  // [text token, background token, minimum ratio]
  const pairs: Array<[string, string, number]> = [
    ["ink", "card", 4.5],
    ["ink", "page", 4.5],
    ["ink-2", "card", 4.5],
    ["ink-2", "page", 4.5],
    ["heading", "card", 4.5],
    ["heading", "page", 4.5],
    ["orange-ink", "card", 4.5],
    ["orange-ink", "orange-lt", 4.5],
    ["danger-ink", "danger-lt", 4.5],
    ["ok-ink", "ok-lt", 4.5],
    ["amber-ink", "amber-lt", 4.5],
    ["bar-ink", "navy", 4.5],
    ["bar-flag", "navy", 4.5],
  ];

  for (const [scheme, value] of [["light", lightValue], ["dark", darkValue]] as const) {
    it(`keeps text readable in the ${scheme} scheme`, () => {
      for (const [fg, bg, min] of pairs) {
        const a = value(fg)!;
        const b = value(bg)!;
        expect(contrast(a, b), `${scheme}: ${fg} ${a} on ${bg} ${b}`).toBeGreaterThanOrEqual(min);
      }
      // white text on the filled buttons, badges and the selected language
      expect(contrast("#ffffff", value("action")!), `${scheme}: white on action`).toBeGreaterThanOrEqual(4.5);
      expect(contrast("#ffffff", value("orange-strong")!), `${scheme}: white on orange-strong`).toBeGreaterThanOrEqual(4.5);
    });
  }

  it("keeps the chat screen's neutral text readable once it is remapped for dark", () => {
    const page = scoped["--color-slate-50"]!;
    const card = dark["--ans-card"]!;
    for (const step of ["400", "500", "600", "700", "800", "900"]) {
      const text = scoped[`--color-slate-${step}`]!;
      expect(contrast(text, page), `slate-${step} on page`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(text, card), `slate-${step} on card`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("answer components use tokens, not fixed colours", () => {
  const dir = path.join(root, "src/components/chat/answer");
  const files = [
    ...fs.readdirSync(dir).filter((f) => /\.tsx?$/.test(f)).map((f) => path.join(dir, f)),
    path.join(root, "src/components/chat/Markdown.tsx"),
    path.join(root, "src/components/chat/TTSButton.tsx"),
  ];
  const FIXED = /\b(?:bg|text|border|ring|divide|outline|fill|stroke|from|to|via|decoration|shadow|accent|caret)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black|navy|brand)(?:-[0-9]+)?(?:\/[0-9]+)?|#[0-9a-fA-F]{3,8}\b|\brgba?\(/g;
  // The one intended exception: white (or a white wash) on the navy title bar and on filled buttons, which are navy/orange in both schemes.
  const ALLOWED = /^(?:text-white|outline-white|(?:bg|border)-white\/\d+)$/;

  it("scans the answer components", () => {
    expect(files.length).toBeGreaterThan(10);
  });

  for (const file of files) {
    it(`${path.relative(root, file).replace(/\\/g, "/")} has no fixed palette colour`, () => {
      const source = fs.readFileSync(file, "utf8");
      const fixed = (source.match(FIXED) ?? []).filter((m) => !ALLOWED.test(m));
      expect(fixed).toEqual([]);
    });
  }
});
