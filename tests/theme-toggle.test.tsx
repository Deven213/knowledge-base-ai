// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { THEME_ATTRIBUTE, THEME_STORAGE_KEY } from "@/lib/theme";

// The light / dark switch: a real, accessible switch that changes <html data-theme>, remembers the choice and follows other tabs.
// It does not follow the device's own dark/light setting: the page opens light.

let systemDark = false;
let systemListeners: Array<() => void> = [];

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute(THEME_ATTRIBUTE);
  systemDark = false;
  systemListeners = [];
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    get matches() {
      return systemDark && query.includes("dark");
    },
    media: query,
    addEventListener: (_: string, l: () => void) => systemListeners.push(l),
    removeEventListener: (_: string, l: () => void) => {
      systemListeners = systemListeners.filter((x) => x !== l);
    },
  })) as unknown as typeof window.matchMedia;
});
afterEach(cleanup);

const html = () => document.documentElement.getAttribute(THEME_ATTRIBUTE);
const toggle = () => screen.getByRole("switch", { name: "Dark mode" });

describe("ThemeToggle", () => {
  it("is a switch named Dark mode, off in the light theme", () => {
    document.documentElement.setAttribute(THEME_ATTRIBUTE, "light");
    render(<ThemeToggle />);
    expect(toggle().getAttribute("aria-checked")).toBe("false");
    expect(toggle().getAttribute("title")).toBe("Switch to dark mode");
  });

  it("reads the theme the page already shows (set before first paint), so it is on in dark", () => {
    document.documentElement.setAttribute(THEME_ATTRIBUTE, "dark");
    render(<ThemeToggle />);
    expect(toggle().getAttribute("aria-checked")).toBe("true");
    expect(toggle().getAttribute("title")).toBe("Switch to light mode");
  });

  it("switches the whole page and remembers the choice", () => {
    document.documentElement.setAttribute(THEME_ATTRIBUTE, "light");
    render(<ThemeToggle />);
    fireEvent.click(toggle());
    expect(html()).toBe("dark");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(toggle().getAttribute("aria-checked")).toBe("true");
    fireEvent.click(toggle());
    expect(html()).toBe("light");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
    expect(toggle().getAttribute("aria-checked")).toBe("false");
  });

  it("works from the keyboard (a button: Enter and Space activate it, and it takes focus)", () => {
    document.documentElement.setAttribute(THEME_ATTRIBUTE, "light");
    render(<ThemeToggle />);
    toggle().focus();
    expect(document.activeElement).toBe(toggle());
    expect(toggle().tagName).toBe("BUTTON");
    expect(toggle().getAttribute("type")).toBe("button");
    fireEvent.click(toggle()); // what the browser dispatches for Enter or Space on a focused button
    expect(html()).toBe("dark");
  });

  it("both icons are in the page and hidden by CSS, so the right one shows from the first paint", () => {
    document.documentElement.setAttribute(THEME_ATTRIBUTE, "light");
    const { container } = render(<ThemeToggle />);
    const icons = container.querySelectorAll("svg");
    expect(icons).toHaveLength(2);
    expect([...icons].every((i) => i.getAttribute("aria-hidden") === "true")).toBe(true);
    expect([...icons].map((i) => i.getAttribute("class")).join(" ")).toMatch(/dark:hidden/);
    expect([...icons].map((i) => i.getAttribute("class")).join(" ")).toMatch(/dark:block/);
  });

  it("does NOT follow the device: a dark device leaves the page light until someone switches it", () => {
    document.documentElement.setAttribute(THEME_ATTRIBUTE, "light");
    render(<ThemeToggle />);
    systemDark = true;
    act(() => systemListeners.forEach((l) => l()));
    expect(html()).toBe("light");
    expect(toggle().getAttribute("aria-checked")).toBe("false");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  it("keeps a saved choice when the device changes", () => {
    document.documentElement.setAttribute(THEME_ATTRIBUTE, "light");
    render(<ThemeToggle />);
    fireEvent.click(toggle()); // chooses dark
    systemDark = false;
    act(() => systemListeners.forEach((l) => l()));
    expect(html()).toBe("dark");
    expect(toggle().getAttribute("aria-checked")).toBe("true");
  });

  it("follows a choice made in another tab", () => {
    document.documentElement.setAttribute(THEME_ATTRIBUTE, "light");
    render(<ThemeToggle />);
    localStorage.setItem(THEME_STORAGE_KEY, "dark"); // what the other tab did
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: THEME_STORAGE_KEY, newValue: "dark" }));
    });
    expect(html()).toBe("dark");
    expect(toggle().getAttribute("aria-checked")).toBe("true");
  });

  it("ignores storage changes that are not about the theme", () => {
    document.documentElement.setAttribute(THEME_ATTRIBUTE, "light");
    render(<ThemeToggle />);
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: "kb.language", newValue: "hi" }));
    });
    expect(html()).toBe("light");
  });

  it("two switches on a page stay in step", () => {
    document.documentElement.setAttribute(THEME_ATTRIBUTE, "light");
    render(
      <>
        <ThemeToggle />
        <ThemeToggle />
      </>,
    );
    const [a, b] = screen.getAllByRole("switch");
    fireEvent.click(a!);
    expect(a!.getAttribute("aria-checked")).toBe("true");
    expect(b!.getAttribute("aria-checked")).toBe("true");
  });

  it("stops listening for changes from other tabs when it leaves the page", () => {
    document.documentElement.setAttribute(THEME_ATTRIBUTE, "light");
    const { unmount } = render(<ThemeToggle />);
    unmount();
    localStorage.setItem(THEME_STORAGE_KEY, "dark");
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: THEME_STORAGE_KEY, newValue: "dark" }));
    });
    expect(html()).toBe("light"); // nobody is listening any more, so nothing applied it
  });
});
