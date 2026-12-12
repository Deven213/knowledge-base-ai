"use client";

import { useSyncExternalStore } from "react";

const QUERY = "(min-width: 768px)"; // Tailwind's `md`

function subscribe(onChange: () => void): () => void {
  if (typeof window === "undefined" || !window.matchMedia) return () => undefined;
  const media = window.matchMedia(QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

/**
 * True from the `md` breakpoint up. The Documents list draws either the table or the cards, never both, so a screen reader and the
 * page never see every document twice. Without matchMedia (the server, a test) it says yes, which is the table.
 */
export function useIsDesktop(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => (typeof window === "undefined" || !window.matchMedia ? true : window.matchMedia(QUERY).matches),
    () => true,
  );
}
