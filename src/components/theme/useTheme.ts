"use client";

import { useCallback, useSyncExternalStore } from "react";
import { applyTheme, currentTheme, resolveTheme, saveTheme, THEME_STORAGE_KEY, type Theme } from "@/lib/theme";

// The theme lives on <html data-theme>. This subscribes React to it, so every component that shows the theme follows a change made
// anywhere: the toggle, or another tab (storage event). The device's own dark/light setting is deliberately NOT followed: the page
// opens light and dark is something a person switches on.

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== null && e.key !== THEME_STORAGE_KEY) return;
    applyTheme(resolveTheme());
    emit();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** The theme being shown, and how to change it. On the server it is "light"; the browser corrects it before the first paint (see THEME_INIT_SCRIPT). */
export function useTheme(): { theme: Theme; setTheme: (theme: Theme) => void; toggle: () => void } {
  const theme = useSyncExternalStore(subscribe, currentTheme, () => "light" as Theme);
  const setTheme = useCallback((next: Theme) => {
    saveTheme(next);
    emit();
  }, []);
  const toggle = useCallback(() => setTheme(currentTheme() === "dark" ? "light" : "dark"), [setTheme]);
  return { theme, setTheme, toggle };
}
