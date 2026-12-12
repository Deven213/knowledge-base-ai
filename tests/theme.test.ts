// @vitest-environment jsdom
import vm from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyTheme, currentTheme, DEFAULT_THEME, parseTheme, readStoredTheme, resolveTheme, saveTheme, THEME_ATTRIBUTE, THEME_INIT_SCRIPT, THEME_STORAGE_KEY } from "@/lib/theme";

// Which theme to show, how the choice is remembered, and the script that applies it before the first paint.
// The rule: a saved choice wins; with none saved the page is LIGHT, whatever the device's own dark/light setting says.

/** A device that is set to dark (or light): the page must not care. */
function setSystem(dark: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: dark && query.includes("dark"),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute(THEME_ATTRIBUTE);
  setSystem(false);
});
afterEach(() => vi.restoreAllMocks());

describe("which theme is shown", () => {
  it("accepts only light and dark", () => {
    expect(parseTheme("dark")).toBe("dark");
    expect(parseTheme("light")).toBe("light");
    for (const bad of ["", "DARK", "auto", "system", null, undefined, 1, {}]) expect(parseTheme(bad)).toBeNull();
  });

  it("is light by default", () => {
    expect(DEFAULT_THEME).toBe("light");
    expect(resolveTheme()).toBe("light");
  });

  it("is light when nothing is saved, even on a device set to dark", () => {
    setSystem(true);
    expect(resolveTheme()).toBe("light");
    setSystem(false);
    expect(resolveTheme()).toBe("light");
  });

  it("a saved choice wins, in both directions, whatever the device says", () => {
    setSystem(true);
    localStorage.setItem(THEME_STORAGE_KEY, "light");
    expect(resolveTheme()).toBe("light");
    setSystem(false);
    localStorage.setItem(THEME_STORAGE_KEY, "dark");
    expect(resolveTheme()).toBe("dark");
  });

  it("ignores a saved value that is not a theme and shows light", () => {
    setSystem(true);
    localStorage.setItem(THEME_STORAGE_KEY, "purple");
    expect(readStoredTheme()).toBeNull();
    expect(resolveTheme()).toBe("light");
  });

  it("works when storage is blocked: the page is light and nothing throws", () => {
    setSystem(true);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readStoredTheme()).toBeNull();
    expect(resolveTheme()).toBe("light");
  });
});

describe("saving a choice", () => {
  it("shows it on <html> and remembers it", () => {
    saveTheme("dark");
    expect(document.documentElement.getAttribute(THEME_ATTRIBUTE)).toBe("dark");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(currentTheme()).toBe("dark");
    saveTheme("light");
    expect(document.documentElement.getAttribute(THEME_ATTRIBUTE)).toBe("light");
    expect(readStoredTheme()).toBe("light");
  });

  it("still shows the choice when it cannot be remembered", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    expect(() => saveTheme("dark")).not.toThrow();
    expect(document.documentElement.getAttribute(THEME_ATTRIBUTE)).toBe("dark");
  });

  it("currentTheme reads what is on <html>, and resolves (to light) when nothing is there yet", () => {
    applyTheme("dark");
    expect(currentTheme()).toBe("dark");
    document.documentElement.removeAttribute(THEME_ATTRIBUTE);
    setSystem(true);
    expect(currentTheme()).toBe("light");
  });
});

/** Runs the real before-first-paint script in a sandbox that has only what a page has: localStorage, matchMedia and <html>. */
function runInitScript(env: { stored?: string | "throws"; system?: boolean }) {
  const attrs: Record<string, string> = {};
  const sandbox = {
    localStorage: {
      getItem: (k: string) => {
        if (env.stored === "throws") throw new Error("blocked");
        return k === THEME_STORAGE_KEY && env.stored !== undefined ? env.stored : null;
      },
    },
    window: { matchMedia: () => ({ matches: env.system === true }) },
    document: { documentElement: { setAttribute: (k: string, v: string) => (attrs[k] = v) } },
  };
  vm.runInNewContext(THEME_INIT_SCRIPT, sandbox);
  return attrs[THEME_ATTRIBUTE];
}

describe("the script that runs before the first paint", () => {
  it("is a self-contained script with nothing in it that varies per request", () => {
    expect(THEME_INIT_SCRIPT).toContain(THEME_STORAGE_KEY);
    expect(THEME_INIT_SCRIPT).not.toMatch(/\$\{|<\/script/i);
  });

  it("does not look at the device's dark/light setting at all", () => {
    expect(THEME_INIT_SCRIPT).not.toMatch(/matchMedia|prefers-color-scheme/);
  });

  it("applies a saved choice", () => {
    expect(runInitScript({ stored: "dark", system: false })).toBe("dark");
    expect(runInitScript({ stored: "light", system: true })).toBe("light");
  });

  it("opens light when nothing (or something invalid) is saved, even on a dark device", () => {
    expect(runInitScript({ system: true })).toBe("light");
    expect(runInitScript({ system: false })).toBe("light");
    expect(runInitScript({ stored: "banana", system: true })).toBe("light");
  });

  it("never throws and always sets a theme, even with storage blocked", () => {
    expect(runInitScript({ stored: "throws", system: true })).toBe("light");
    expect(runInitScript({ stored: "throws", system: false })).toBe("light");
  });

  it("agrees with resolveTheme in every combination (the page and the app can never disagree)", () => {
    for (const stored of [undefined, "light", "dark", "junk"]) {
      for (const system of [true, false]) {
        localStorage.clear();
        if (stored !== undefined) localStorage.setItem(THEME_STORAGE_KEY, stored);
        setSystem(system);
        expect(runInitScript({ stored, system })).toBe(resolveTheme());
      }
    }
  });
});
