// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FEATURE_CATEGORIES, resolveFeatures, type FeatureKey } from "@/lib/features";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/settings/features" }));

import { FeatureManagement } from "@/components/settings/FeatureManagement";

const states = (enabled: Partial<Record<FeatureKey, boolean>> = {}) => resolveFeatures({ chat: true, knowledge_base: true, documents: true, ...enabled });
const row = (name: string) => within(screen.getByRole("heading", { name, level: 3 }).closest("li")!);
const fetchMock = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const answer = (body: unknown, ok = true, status = ok ? 200 : 400) => fetchMock.mockResolvedValue({ ok, status, json: async () => body });

describe("Feature Management", () => {
  it("groups every module under its category with a count, and gives each a switch and a status word", () => {
    render(<FeatureManagement initial={states()} />);

    for (const category of FEATURE_CATEGORIES) expect(screen.getByRole("heading", { name: category, level: 2 })).toBeTruthy();
    expect(screen.getAllByRole("switch")).toHaveLength(states().length);
    expect(row("Chat").getByText("On")).toBeTruthy(); // on / off is a word, not only a colour
    expect(row("Chat").getByRole("switch", { name: "Disable Chat" }).getAttribute("aria-checked")).toBe("true");
    expect(row("AI Agents").getByText("Off")).toBeTruthy();
    expect(row("AI Agents").getByText("Coming soon")).toBeTruthy(); // a module that isn't built yet says so
    expect(screen.getByText(/modules are available/)).toBeTruthy();
  });

  it("explains a dependency in plain words, and a blocked module can't be switched", () => {
    render(<FeatureManagement initial={states({ knowledge_base: false })} />);

    const documents = row("Documents");
    expect(documents.getByText("Unavailable")).toBeTruthy(); // switched on, but its dependency is off
    expect(documents.getByText(/which is turned off/).textContent).toMatch(/Needs Knowledge Base, which is turned off\. This stays switched on but can't be used until Knowledge Base is back on\./);
    expect((documents.getByRole("switch") as HTMLButtonElement).disabled).toBe(true);
    // The module it depends on can be switched back on.
    expect((row("Knowledge Base").getByRole("switch") as HTMLButtonElement).disabled).toBe(false);
  });

  it("says what a working dependency is, and what to do first when a switched-off module needs one that is off", () => {
    render(<FeatureManagement initial={states({ knowledge_base: true, sync_integrations: false, website_scraper: false })} />);
    expect(row("Documents").getByText(/Needs/).textContent).toBe("Needs Knowledge Base to be on.");
    expect(row("Website Scraper").getByText(/Turn Integrations on first to enable this\./)).toBeTruthy();
  });

  it("switches a module, tells you in a toast that is announced, and refreshes the sidebar and page gates", async () => {
    const after = states({ chat: false });
    answer({ features: after });
    render(<FeatureManagement initial={states()} />);

    fireEvent.click(row("Chat").getByRole("switch", { name: "Disable Chat" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/features/chat", expect.objectContaining({ method: "PUT", body: JSON.stringify({ enabled: false }) })));
    const toast = await screen.findByRole("status");
    expect(toast.textContent).toContain("Chat disabled.");
    expect(router.refresh).toHaveBeenCalled();
    expect(row("Chat").getByText("Off")).toBeTruthy();
    expect(toast.className).not.toMatch(/bg-slate-900/); // the shared Toast, not a page-made one
  });

  it("names the other modules that stopped working because of the change", async () => {
    answer({ features: states({ knowledge_base: false }) });
    render(<FeatureManagement initial={states()} />);

    fireEvent.click(row("Knowledge Base").getByRole("switch", { name: "Disable Knowledge Base" }));

    expect((await screen.findByRole("status")).textContent).toMatch(/Knowledge Base disabled\. Now unavailable: .*Documents/);
  });

  it("shows the server's reason in a toast that is announced as an alert, and leaves the switch where it was", async () => {
    answer({ error: "You don't have permission to do that." }, false, 403);
    render(<FeatureManagement initial={states()} />);

    fireEvent.click(row("Chat").getByRole("switch", { name: "Disable Chat" }));

    expect((await screen.findByRole("alert")).textContent).toContain("You don't have permission to do that.");
    expect(row("Chat").getByRole("switch").getAttribute("aria-checked")).toBe("true");
    expect(router.refresh).not.toHaveBeenCalled();
  });
});
