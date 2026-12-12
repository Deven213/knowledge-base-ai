// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthHeading, AuthShell } from "@/components/auth/AuthShell";
import { EyeToggle } from "@/components/auth/EyeToggle";
import { LandingHeader } from "@/components/landing/LandingHeader";

// The screens outside the app (landing, sign-in, invitation, change password) have no sidebar, so each carries the light / dark switch itself.

const peekInvitation = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({ api: { peekInvitation, acceptInvitation: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }) }));

import { AcceptInvite } from "@/components/auth/AcceptInvite";

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
});
afterEach(cleanup);

const themeSwitch = () => screen.getByRole("switch", { name: "Dark mode" });

describe("AuthShell (sign-in, invitation and change-password frame)", () => {
  it("has the theme switch in its header and the screen's content in one card", () => {
    render(
      <AuthShell>
        <p>The screen</p>
      </AuthShell>,
    );
    const header = screen.getByRole("banner");
    expect(within(header).getByRole("switch", { name: "Dark mode" })).toBeTruthy();
    expect(screen.getByText("The screen").closest(".card")).not.toBeNull();
  });

  it("links the logo to the landing page, unless the screen must not be left (forced password change)", () => {
    const { unmount } = render(<AuthShell>x</AuthShell>);
    expect(screen.getByRole("link", { name: /home/i }).getAttribute("href")).toBe("/");
    unmount();
    render(<AuthShell homeLink={false}>x</AuthShell>);
    expect(screen.queryByRole("link", { name: /home/i })).toBeNull();
    expect(themeSwitch()).toBeTruthy(); // still there: the theme is a display choice, not a way out
  });

  it("shows header actions beside the theme switch", () => {
    render(<AuthShell actions={<a href="/somewhere">Somewhere</a>}>x</AuthShell>);
    const header = screen.getByRole("banner");
    expect(within(header).getByRole("link", { name: "Somewhere" })).toBeTruthy();
    expect(within(header).getByRole("switch", { name: "Dark mode" })).toBeTruthy();
  });

  it("AuthHeading is the one h1, with an optional line under it", () => {
    render(<AuthHeading title="Sign in">Use your work email.</AuthHeading>);
    expect(screen.getByRole("heading", { level: 1, name: "Sign in" })).toBeTruthy();
    expect(screen.getByText("Use your work email.")).toBeTruthy();
  });
});

describe("EyeToggle", () => {
  it("is a named button that says what it will do, and reports the click", () => {
    const onToggle = vi.fn();
    const { rerender } = render(<EyeToggle shown={false} onToggle={onToggle} />);
    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(onToggle).toHaveBeenCalledTimes(1);
    rerender(<EyeToggle shown onToggle={onToggle} />);
    expect(screen.getByRole("button", { name: "Hide password" })).toBeTruthy();
    expect((screen.getByRole("button", { name: "Hide password" }) as HTMLButtonElement).type).toBe("button"); // never submits the form it sits in
  });
});

describe("the invitation screen", () => {
  it("shows a loading state that is announced, then explains a link that does not work", async () => {
    peekInvitation.mockRejectedValue(new Error("not found"));
    render(
      <AuthShell>
        <AcceptInvite token="t" />
      </AuthShell>,
    );
    expect(screen.getByRole("status").getAttribute("aria-busy")).toBe("true");
    expect(screen.getByText("Checking your invitation…")).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "This link isn't valid" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to sign in" }).getAttribute("href")).toBe("/login");
    expect(themeSwitch()).toBeTruthy();
  });
});

describe("the landing header", () => {
  it("carries the theme switch in the bar (so a phone can reach it without opening the menu)", () => {
    render(<LandingHeader signedIn={false} />);
    const header = screen.getByRole("banner");
    expect(within(header).getByRole("switch", { name: "Dark mode" })).toBeTruthy();
    // closed or open, the switch stays in the bar and is not part of the collapsible menu
    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    expect(within(document.getElementById("landing-menu")!).queryByRole("switch")).toBeNull();
    expect(within(header).getByRole("switch", { name: "Dark mode" })).toBeTruthy();
  });

  it("offers one main action: Open app when signed in, Try Demo when a demo account is offered, otherwise Get started", () => {
    const { unmount } = render(<LandingHeader signedIn />);
    expect(screen.getByRole("link", { name: /Open app/ }).getAttribute("href")).toBe("/app");
    expect(screen.queryByRole("link", { name: "Sign In" })).toBeNull();
    unmount();

    const demo = render(<LandingHeader signedIn={false} demoAvailable />);
    expect(screen.getByRole("link", { name: "Try Demo" }).getAttribute("href")).toBe("/login");
    expect(screen.getByRole("link", { name: "Sign In" })).toBeTruthy();
    demo.unmount();

    render(<LandingHeader signedIn={false} />);
    expect(screen.queryByRole("link", { name: "Try Demo" })).toBeNull(); // never advertises a demo that is not offered
    expect(screen.getByRole("link", { name: "Get started" })).toBeTruthy();
  });

  it("the menu button opens and closes the phone menu, says so, and Escape closes it", () => {
    render(<LandingHeader signedIn={false} />);
    const button = screen.getByRole("button", { name: "Open menu" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(document.getElementById("landing-menu")).toBeNull();

    fireEvent.click(button);
    expect(screen.getByRole("button", { name: "Close menu" }).getAttribute("aria-expanded")).toBe("true");
    const menu = document.getElementById("landing-menu")!;
    expect(within(menu).getByRole("link", { name: "Features" }).getAttribute("href")).toBe("#features");
    expect(within(menu).getByRole("link", { name: "How it works" }).getAttribute("href")).toBe("#how-it-works");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(document.getElementById("landing-menu")).toBeNull();
    expect(screen.getByRole("button", { name: "Open menu" }).getAttribute("aria-expanded")).toBe("false");
  });

  it("choosing a menu link closes the menu", async () => {
    render(<LandingHeader signedIn={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    const menu = document.getElementById("landing-menu")!;
    fireEvent.click(within(menu).getByRole("link", { name: "Sources" }));
    await waitFor(() => expect(document.getElementById("landing-menu")).toBeNull());
  });
});

describe("every screen outside the app uses the shared frame (so every one has the theme switch)", () => {
  it.each(["src/app/login/page.tsx", "src/app/invite/page.tsx", "src/app/change-password/page.tsx"])("%s renders inside AuthShell", async (file) => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const source = fs.readFileSync(path.join(process.cwd(), file), "utf8");
    expect(source).toContain("<AuthShell");
  });

  it("the landing header (the only header of the public page) renders the theme switch", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    expect(fs.readFileSync(path.join(process.cwd(), "src/components/landing/LandingHeader.tsx"), "utf8")).toContain("<ThemeToggle />");
    expect(fs.readFileSync(path.join(process.cwd(), "src/app/page.tsx"), "utf8")).toContain("<LandingHeader");
  });
});
