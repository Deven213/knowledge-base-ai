import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The dark scheme covers the whole app, not one screen. These tests guard that: the scope is on <body>, the scale it re-points is
// complete for every colour the components use, and the solid fills that carry a white label stay readable in both schemes.

const root = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
const css = read("src/app/globals.css").replace(/\/\*[\s\S]*?\*\//g, "");

function luminance(hex: string): number {
  const n = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

/** The value declared for `property` inside the rule whose selector contains `selector`. */
function ruleValue(selector: string, property: string): string {
  const at = css.indexOf(selector);
  if (at < 0) throw new Error(`no rule for ${selector}`);
  const block = css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
  const m = block.match(new RegExp(`${property}\\s*:\\s*([^;]+);`));
  if (!m) throw new Error(`no ${property} in ${selector}`);
  return m[1]!.trim();
}

/** The dark scale: every `--color-*` declared in the .kb-themed dark block. */
function darkScale(): Record<string, string> {
  const start = css.indexOf('html[data-theme="dark"]) .kb-themed {');
  const end = css.indexOf("}", start);
  const out: Record<string, string> = {};
  for (const m of css.slice(start, end).matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-f]{6})/gi)) out[m[1]!] = m[2]!;
  return out;
}

describe("the theme covers the whole app", () => {
  it("puts the scope on <body>, so every screen follows the switch", () => {
    expect(read("src/app/layout.tsx")).toMatch(/<body className=\{`kb-themed /);
  });

  it("switches the browser's own controls (scrollbars, form widgets) with the theme", () => {
    expect(css).toMatch(/:where\(html\[data-theme="dark"\]\)\s*\{\s*color-scheme:\s*dark/);
  });

  it("re-points every palette colour the components use (no pale-on-white or dark-on-dark leftovers)", () => {
    const scale = darkScale();
    const used = new Set<string>();
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
        const rel = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(rel);
        else if (/\.tsx?$/.test(entry.name)) {
          const re = /\b(?:bg|text|border|ring|divide|placeholder|hover:bg|hover:text)-(red|amber|emerald|blue|orange|teal|sky|violet|yellow)-(50|100|200|300|700|800|900)\b/g;
          for (const m of read(rel).matchAll(re)) used.add(`--color-${m[1]}-${m[2]}`);
        }
      }
    };
    walk("src");
    const missing = [...used].filter((v) => !scale[v]);
    expect(missing, `palette colours used in components but not re-pointed for dark: ${missing.join(", ")}`).toEqual([]);
  });
});

describe("solid fills with a white label", () => {
  it("keep their own strong colour in dark, readable with white text (4.5:1)", () => {
    const fills = {
      danger: ruleValue(":is(.bg-red-600, .btn-danger) {", "background-color"),
      "danger (hover)": ruleValue(".hover\\:bg-red-700, .hover\\:bg-red-500):hover {", "background-color"),
      brand: ruleValue(".kb-themed .bg-brand-600 {", "background-color"),
      "brand (hover)": ruleValue(".kb-themed .hover\\:bg-brand-700:hover {", "background-color"),
    };
    for (const [label, fill] of Object.entries(fills)) expect(contrast("#ffffff", fill), `${label} fill ${fill}`).toBeGreaterThanOrEqual(4.5);
  });

  it("brand-600 (a fill in light, white text on it) reaches 4.5:1", () => {
    const brand600 = css.match(/@theme\s*\{[\s\S]*?--color-brand-600:\s*(#[0-9a-f]{6})/i)![1]!;
    expect(contrast("#ffffff", brand600)).toBeGreaterThanOrEqual(4.5);
  });

  it("brand-coloured text and links are readable on the dark page", () => {
    const scale = darkScale();
    expect(contrast(scale["--color-brand-600"]!, scale["--color-slate-50"]!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(scale["--color-brand-700"]!, scale["--color-brand-50"]!)).toBeGreaterThanOrEqual(4.5);
  });
});
