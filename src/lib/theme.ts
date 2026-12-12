// Light / dark theme: which one to show, how it is remembered, and the script that applies it before the page is painted.
//
// The rule is simple: a choice the person made (saved in this browser) wins; with no saved choice the page is LIGHT (the white
// look), whatever the device's own dark/light setting is. Dark is something a person switches on. The theme is the `data-theme`
// attribute on <html>; globals.css reads it to pick the colours.

export type Theme = "light" | "dark";

/** Where the choice is saved (this browser only; it is a display preference, never sent anywhere). */
export const THEME_STORAGE_KEY = "kb.theme";

export const THEME_ATTRIBUTE = "data-theme";

export function parseTheme(value: unknown): Theme | null {
  return value === "light" || value === "dark" ? value : null;
}

/** What a page shows until someone chooses otherwise. */
export const DEFAULT_THEME: Theme = "light";

/** The choice saved in this browser, if any (null when none, or when storage is unavailable). */
export function readStoredTheme(): Theme | null {
  try {
    return parseTheme(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return null;
  }
}

/** What to show right now: the saved choice, else light. */
export function resolveTheme(): Theme {
  return readStoredTheme() ?? DEFAULT_THEME;
}

/** The theme the page is showing, read from <html> (what the script before first paint, or applyTheme, put there). */
export function currentTheme(): Theme {
  if (typeof document === "undefined") return "light";
  return parseTheme(document.documentElement.getAttribute(THEME_ATTRIBUTE)) ?? resolveTheme();
}

export function applyTheme(theme: Theme): void {
  document.documentElement.setAttribute(THEME_ATTRIBUTE, theme);
}

/** Saves a choice and shows it. Storage that can't be written (private mode, blocked) only means the choice isn't remembered. */
export function saveTheme(theme: Theme): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    /* not remembered, but still applied */
  }
  applyTheme(theme);
}

/**
 * Runs in <head> before anything is painted, so a person who chose dark never sees a flash of the light page, and the first paint
 * already has the right colours. It is a fixed string with nothing from a request in it. If nothing valid is saved, or storage is
 * blocked, the page is light.
 */
export const THEME_INIT_SCRIPT = `(function(){var t=null;try{t=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)})}catch(e){}if(t!=="light"&&t!=="dark")t=${JSON.stringify(DEFAULT_THEME)};document.documentElement.setAttribute(${JSON.stringify(THEME_ATTRIBUTE)},t)})()`;
