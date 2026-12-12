// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ pathname: "/settings/team" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname }));

import { SettingsTabs } from "@/components/settings/SettingsTabs";

afterEach(cleanup);

const tabs = () => within(screen.getByRole("navigation", { name: "Settings" })).getAllByRole("link");

describe("Settings tabs (the only way between the four Settings pages)", () => {
  it("links to all four pages, in order, by name", () => {
    render(<SettingsTabs />);
    expect(tabs().map((t) => [t.textContent?.trim(), t.getAttribute("href")])).toEqual([
      ["General", "/settings/general"],
      ["Team", "/settings/team"],
      ["Feature Management", "/settings/features"],
      ["Security", "/settings/security"],
    ]);
  });

  it("marks the page you are on, and only that one, for screen readers as well as by colour", () => {
    nav.pathname = "/settings/features";
    render(<SettingsTabs />);

    const current = tabs().filter((t) => t.getAttribute("aria-current") === "page");
    expect(current.map((t) => t.textContent?.trim())).toEqual(["Feature Management"]);
    expect(current[0]!.className).toMatch(/border-brand-600/); // an underline, not only a text colour
    expect(tabs().find((t) => t.textContent?.trim() === "Team")!.className).toMatch(/border-transparent/);
  });

  it("moves the mark when the page changes", () => {
    nav.pathname = "/settings/general";
    const { rerender } = render(<SettingsTabs />);
    expect(tabs().find((t) => t.getAttribute("aria-current"))!.textContent?.trim()).toBe("General");

    nav.pathname = "/settings/security";
    rerender(<SettingsTabs />);
    const current = tabs().filter((t) => t.getAttribute("aria-current") === "page");
    expect(current).toHaveLength(1);
    expect(current[0]!.textContent?.trim()).toBe("Security");
  });

  it("marks none of them on a page that is not one of the four", () => {
    nav.pathname = "/settings/elsewhere";
    render(<SettingsTabs />);
    expect(tabs().some((t) => t.hasAttribute("aria-current"))).toBe(false);
  });

  it("scrolls sideways inside its own box, so a phone's page never does, and no tab wraps or shrinks", () => {
    nav.pathname = "/settings/team";
    render(<SettingsTabs />);
    const scroller = screen.getByRole("navigation", { name: "Settings" });
    expect(scroller.className).toMatch(/overflow-x-auto/);
    expect(scroller.firstElementChild!.className).toMatch(/w-max/); // as wide as the four tabs need, however narrow the screen
    for (const t of tabs()) expect(t.className).toMatch(/shrink-0.*whitespace-nowrap|whitespace-nowrap.*shrink-0/);
  });
});
