"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * True while the screen matches a CSS media query, e.g. "(min-width: 768px)". It lets a screen draw a table on a wide display and
 * cards on a narrow one *instead of both*, so a person (a screen reader, a test) never meets the same controls twice.
 * Where the browser cannot answer (the server render, a test without matchMedia) it returns `fallback`: the wide layout.
 */
export function useMediaQuery(query: string, fallback = true): boolean {
  const subscribe = useCallback(
    (notify: () => void) => {
      if (typeof window.matchMedia !== "function") return () => undefined;
      const list = window.matchMedia(query);
      list.addEventListener("change", notify);
      return () => list.removeEventListener("change", notify);
    },
    [query],
  );
  const snapshot = () => (typeof window.matchMedia === "function" ? window.matchMedia(query).matches : fallback);
  return useSyncExternalStore(subscribe, snapshot, () => fallback);
}

/** The width from which lists are drawn as tables (Tailwind's `md`). Below it they are cards. */
export const useIsWide = () => useMediaQuery("(min-width: 768px)");
