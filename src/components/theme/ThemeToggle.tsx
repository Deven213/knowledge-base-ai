"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "./useTheme";

/**
 * The light / dark switch: one button that is a real switch for assistive technology (role="switch", announced as "Dark mode, on/off").
 * Its icon follows <html data-theme> through CSS, so it is right on the very first paint and doesn't change after hydration.
 */
export function ThemeToggle({ className = "" }: { className?: string }) {
  const { theme, toggle } = useTheme();
  const dark = theme === "dark";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={dark}
      aria-label="Dark mode"
      title={dark ? "Switch to light mode" : "Switch to dark mode"}
      onClick={toggle}
      className={`btn btn-ghost h-9 w-9 shrink-0 p-0 ${className}`}
    >
      <Moon className="h-[18px] w-[18px] dark:hidden" aria-hidden />
      <Sun className="hidden h-[18px] w-[18px] dark:block" aria-hidden />
    </button>
  );
}
