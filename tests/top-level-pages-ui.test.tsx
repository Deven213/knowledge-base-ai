// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IntegrationDTO } from "@/lib/integrations";
import type { AISettingsDTO, ProviderStatusDTO, SessionDTO } from "@/lib/types";
import { resolveFeatures, toAvailability, type FeatureKey } from "@/lib/features";

const apiMock = vi.hoisted(() => ({
  me: vi.fn(),
  listIntegrations: vi.fn(),
  integrationRuns: vi.fn(),
  getAISettings: vi.fn(),
  updateAISettings: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api: apiMock }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }), usePathname: () => "/", notFound: () => undefined }));

import IntegrationsPage from "@/app/admin/integrations/page";
import AIModelSettingsPage from "@/app/admin/ai-models/page";
import GeneralSettingsPage from "@/app/settings/general/page";
import { ComingSoon } from "@/components/admin/ComingSoon";
import { FeatureProvider } from "@/components/features/FeatureProvider";
import { IntegrationPage } from "@/components/integrations/IntegrationPage";

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  apiMock.integrationRuns.mockResolvedValue([]);
});

const integration = (type: IntegrationDTO["type"], over: Partial<IntegrationDTO> = {}): IntegrationDTO => ({
  id: `int-${type}`,
  type,
  name: { website: "Website Scraper", google_drive: "Google Drive", onedrive: "OneDrive" }[type],
  enabled: false,
  status: "disabled",
  configuration: {},
  accountLabel: null,
  lastError: null,
  lastSyncAt: null,
  lastRun: null,
  oauth: type === "website" ? null : { configured: false, missingConfig: ["X"], redirectUri: "http://localhost:3000/cb" },
  connected: type === "website",
  ...over,
});

const features = (off: FeatureKey[] = []) => {
  const map = toAvailability(resolveFeatures({ knowledge_base: true, sync_integrations: true, website_scraper: true, google_drive: true, onedrive: true, ...Object.fromEntries(off.map((k) => [k, false])) }));
  return map;
};
const withFeatures = (ui: React.ReactElement, off: FeatureKey[] = []) => <FeatureProvider availability={features(off)}>{ui}</FeatureProvider>;
const noBack = () => expect(screen.queryByRole("button", { name: "Back" })).toBeNull();

describe("Integrations hub", () => {
  it("has no Back button (it is reached from the sidebar) and one card per integration, each with its real status", async () => {
    apiMock.listIntegrations.mockResolvedValue({
      integrations: [
        integration("website", { enabled: true, status: "success", lastSyncAt: "2026-10-01T10:00:00.000Z", lastRun: { id: "r", integrationId: "int-website", integrationType: "website", integrationName: "Website Scraper", status: "success", startedAt: "2026-10-01T10:00:00.000Z", completedAt: "2026-10-01T10:01:00.000Z", filesFound: 3, filesAdded: 3, filesUpdated: 0, filesSkipped: 0, filesFailed: 0, errorMessage: null } }),
        integration("google_drive"),
        integration("onedrive"),
      ],
      runs: [],
    });
    render(withFeatures(<IntegrationsPage />));

    expect(screen.getByRole("heading", { name: "Integrations", level: 1 })).toBeTruthy();
    noBack();
    const website = await screen.findByRole("region", { name: "Website Scraper" });
    expect(await within(website).findByText("Success")).toBeTruthy();
    expect(within(website).getByRole("link", { name: "Open Website Scraper" }).getAttribute("href")).toBe("/admin/integrations/website-scraper");
    const drive = screen.getByRole("region", { name: "Google Drive" });
    expect(within(drive).getByText("Disabled")).toBeTruthy();
    expect(within(drive).getByText("Needs server setup")).toBeTruthy(); // the keys are missing on this server: said on the card
    expect(within(drive).getByText(/Last sync: Never/)).toBeTruthy();
  });

  it("says a feature is off, with the way to turn it on, instead of offering to open it", async () => {
    apiMock.listIntegrations.mockResolvedValue({ integrations: [integration("website"), integration("google_drive"), integration("onedrive")], runs: [] });
    render(withFeatures(<IntegrationsPage />, ["onedrive"]));

    const onedrive = await screen.findByRole("region", { name: "OneDrive" });
    expect(within(onedrive).getByText("Off")).toBeTruthy();
    expect(within(onedrive).getByRole("link", { name: "Feature Management" }).getAttribute("href")).toBe("/settings/features");
    expect(within(onedrive).queryByRole("link", { name: /Open/ })).toBeNull();
  });

  it("shows the error in words when the list can't be loaded", async () => {
    apiMock.listIntegrations.mockRejectedValue(new Error("Could not reach the server."));
    render(withFeatures(<IntegrationsPage />));
    expect((await screen.findByRole("alert")).textContent).toContain("Could not reach the server.");
  });
});

describe("An integration's own page", () => {
  it("keeps Back (it has a real parent), and shows status, the switch, settings, last sync and history", async () => {
    apiMock.listIntegrations.mockResolvedValue({ integrations: [integration("website", { enabled: true, status: "error", lastError: "The website refused the connection." })], runs: [] });
    render(<IntegrationPage type="website">{() => <p>website settings</p>}</IntegrationPage>);

    expect(screen.getByRole("button", { name: "Back" })).toBeTruthy();
    expect(await screen.findByText("website settings")).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Turn off Website Scraper" })).toBeTruthy();
    expect(screen.getByText("Error")).toBeTruthy();
    expect(screen.getByText("The website refused the connection.")).toBeTruthy(); // the server's reason is no longer hidden
    expect(screen.getByRole("heading", { name: "Last sync" })).toBeTruthy();
    expect(screen.getByText("No syncs yet")).toBeTruthy(); // the history's empty state says what to do
  });

  it("says that it is off, and blocks its settings, when it is switched off", async () => {
    apiMock.listIntegrations.mockResolvedValue({ integrations: [integration("onedrive")], runs: [] });
    render(<IntegrationPage type="onedrive">{() => <button type="button">a setting</button>}</IntegrationPage>);

    expect(await screen.findByText(/OneDrive is off\./)).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Turn on OneDrive" })).toBeTruthy();
    expect(screen.getByText("a setting").closest("[inert]")).toBeTruthy();
  });
});

describe("AI Model Settings", () => {
  const provider = (over: Partial<ProviderStatusDTO> = {}): ProviderStatusDTO => ({
    provider: "gemini",
    label: "Google Gemini",
    key: { configured: true, last4: "wxyz", envVar: "GEMINI_API_KEY" },
    model: { value: "gemini-test-1", source: "env", envValue: "gemini-test-1", envVar: "GEMINI_MODEL" },
    capabilities: { imageInput: true },
    ready: true,
    ...over,
  });
  const settings = (over: Partial<AISettingsDTO> = {}): AISettingsDTO => ({
    activeProvider: "gemini",
    providers: [provider(), provider({ provider: "openai", label: "OpenAI", key: { configured: false, last4: null, envVar: "OPENAI_API_KEY" }, ready: false }), provider({ provider: "anthropic", label: "Anthropic Claude", ready: false })],
    ...over,
  });

  it("has no Back button, summarises the current model, and offers only the provider in use", async () => {
    apiMock.getAISettings.mockResolvedValue(settings());
    render(<AIModelSettingsPage />);

    expect(await screen.findByRole("heading", { name: "Current AI model" })).toBeTruthy();
    noBack();
    expect(screen.getByText("Active · Ready")).toBeTruthy();
    expect(screen.getAllByText("gemini-test-1").length).toBeGreaterThan(0);
    expect(screen.queryByText("OpenAI")).toBeNull(); // the page hides the providers that are not in use
    expect(screen.queryByText("Anthropic Claude")).toBeNull();
  });

  it("shows the key only as its last four characters and where it comes from, never the key", async () => {
    apiMock.getAISettings.mockResolvedValue(settings());
    render(<AIModelSettingsPage />);

    expect(await screen.findByText("••••wxyz")).toBeTruthy();
    expect(screen.getByText(/from \.env/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/AIza|sk-/);
  });

  it("says what is missing for a provider that is not ready", async () => {
    apiMock.getAISettings.mockResolvedValue(settings({ providers: [provider({ key: { configured: false, last4: null, envVar: "GEMINI_API_KEY" }, ready: false })] }));
    render(<AIModelSettingsPage />);

    expect(await screen.findByText("Active · Needs setup")).toBeTruthy();
    expect(screen.getByText("Missing")).toBeTruthy();
    expect(screen.getAllByText(/GEMINI_API_KEY/).length).toBeGreaterThan(0);
  });

  it("saves a model ID for the provider through the Model ID field", async () => {
    apiMock.getAISettings.mockResolvedValue(settings());
    apiMock.updateAISettings.mockResolvedValue(settings());
    render(<AIModelSettingsPage />);

    const field = (await screen.findByLabelText("Model ID")) as HTMLInputElement;
    expect(field.getAttribute("aria-describedby")).toBeTruthy(); // the hint "Using …" is read with it
    fireEvent.change(field, { target: { value: "gemini-next" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(apiMock.updateAISettings).toHaveBeenCalledWith({ models: { gemini: "gemini-next" } }));
    expect(await screen.findByText("Model saved.")).toBeTruthy();
  });

  it("shows the error and no page when the settings can't be loaded", async () => {
    apiMock.getAISettings.mockRejectedValue(new Error("Could not reach the server."));
    render(<AIModelSettingsPage />);
    expect((await screen.findByRole("alert")).textContent).toContain("Could not reach the server.");
    expect(screen.queryByRole("heading", { name: "Current AI model" })).toBeNull();
  });
});

describe("General settings", () => {
  const session = { user: { id: "u", email: "ann@acme.test", displayName: "Ann", isPlatformAdmin: false }, organization: { id: "o", name: "Acme", slug: "acme", role: "admin" }, permissions: [] } as unknown as SessionDTO;

  it("shows the workspace and role you are signed in with, and points at where to change things", async () => {
    apiMock.me.mockResolvedValue(session);
    render(<GeneralSettingsPage />);

    expect(await screen.findByText("Acme")).toBeTruthy();
    expect(screen.getByText("Administrator")).toBeTruthy();
    expect(screen.getByText("ann@acme.test")).toBeTruthy();
    noBack();
    const link = (name: RegExp) => screen.getByRole("link", { name }).getAttribute("href");
    expect(link(/^Team/)).toBe("/settings/team");
    expect(link(/^Feature Management/)).toBe("/settings/features");
    expect(link(/^Security/)).toBe("/settings/security");
    expect(screen.getByText(/never typed into the app/)).toBeTruthy(); // API keys stay in .env
  });

  it("still points at the other pages when the session can't be read, and says why", async () => {
    apiMock.me.mockRejectedValue(new Error("Could not reach the server."));
    render(<GeneralSettingsPage />);
    expect((await screen.findByRole("alert")).textContent).toContain("Could not reach the server.");
    expect(screen.getByRole("link", { name: /^Team/ })).toBeTruthy();
  });
});

describe("Coming-soon pages", () => {
  it("say what the section is for, what is planned, and that nothing is active, with no Back button", () => {
    render(<ComingSoon slug="ai-agents" />);

    expect(screen.getByRole("heading", { name: "AI Agents", level: 1 })).toBeTruthy();
    expect(screen.getByText("Coming soon")).toBeTruthy();
    expect(screen.getByText(/Nothing on this page is active/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Planned" })).toBeTruthy();
    expect(screen.getAllByRole("listitem").length).toBeGreaterThanOrEqual(3);
    noBack();
    expect(screen.getByRole("link", { name: "Go to Dashboard" }).getAttribute("href")).toBe("/admin");
    expect(screen.getByRole("link", { name: "Manage Documents" }).getAttribute("href")).toBe("/admin/documents");
  });
});
