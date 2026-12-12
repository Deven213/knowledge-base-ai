// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FeatureKey } from "@/lib/features";
import { availability, conversation, doc, failedDoc, processingDoc, session, staleDoc, stats } from "./documents-ui-fixtures";

const apiMock = vi.hoisted(() => ({
  stats: vi.fn(),
  listDocuments: vi.fn(),
  listConversations: vi.fn(),
  me: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api: apiMock }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn() }),
  usePathname: () => "/admin",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/admin/UploadDialog", () => ({
  UploadDialog: ({ open }: { open: boolean }) => (open ? <div role="dialog" aria-label="Upload files (stub)" /> : null),
}));

import { FeatureProvider } from "@/components/features/FeatureProvider";
import DashboardPage from "@/app/admin/(dashboard)/page";
import { relativeTime } from "@/components/dashboard/format";

const N = (n: number) => n.toLocaleString();

function renderDashboard(features: Partial<Record<FeatureKey, boolean>> = {}) {
  return render(
    <FeatureProvider availability={availability(features)}>
      <DashboardPage />
    </FeatureProvider>,
  );
}

/** The stat tile with this label (a status badge or a heading elsewhere on the page may use the same word, so look for the tile's big number). */
function tile(label: string): HTMLElement {
  const found = screen
    .getAllByText(label)
    .map((el) => el.closest(".card") as HTMLElement | null)
    .find((card) => card?.querySelector(".text-2xl"));
  if (!found) throw new Error(`No tile labelled ${label}`);
  return found;
}
/** The big number inside a tile. */
const valueEl = (label: string) => tile(label).children[1] as HTMLElement;
const tileValue = (label: string) => valueEl(label).textContent ?? "";

beforeEach(() => {
  vi.clearAllMocks();
  apiMock.me.mockResolvedValue(session("owner"));
  apiMock.listConversations.mockResolvedValue([]);
  apiMock.listDocuments.mockResolvedValue([]);
});
afterEach(cleanup);

describe("Dashboard numbers", () => {
  it("shows every number from the API, with readiness, status tiles and links into the filtered Documents list", async () => {
    // 139 documents: 130 ready (2 of them indexed with an older embedding model), 6 failed, 3 still processing.
    apiMock.stats.mockResolvedValue(
      stats({ documents: { total: 139, ready: 130, failed: 6, chunks: 9507, bytes: 1347051355 }, conversations: 3, questions: 4 }),
    );
    apiMock.listDocuments.mockResolvedValue([doc("a", "A.pdf"), staleDoc("b", "B.pdf"), staleDoc("c", "C.pdf"), failedDoc("f", "F.pdf"), processingDoc("p", "P.pdf")]);

    renderDashboard();

    expect(await screen.findByText(`128 of 139 documents are ready for AI search`)).toBeTruthy();
    const bar = screen.getByRole("progressbar", { name: "Documents ready for AI search" });
    expect(bar.getAttribute("aria-valuenow")).toBe(String(Math.round((128 / 139) * 100)));

    expect(tileValue("Documents ready")).toBe("128");
    expect(within(tile("Documents ready")).getByText(/139 in total · 1\.25 GB/)).toBeTruthy(); // GB, not "1284.65 MB"
    expect(tileValue("Processing")).toBe("3");
    expect(tileValue("Failed")).toBe("6");
    expect(tileValue("Searchable passages")).toBe(N(9507));
    expect(tileValue("Conversations")).toBe("3");
    expect(tileValue("Questions asked")).toBe("4");

    // The doorways into Documents.
    expect(tile("Failed").getAttribute("href")).toBe("/admin/documents?status=failed");
    expect(tile("Processing").getAttribute("href")).toBe("/admin/documents?status=processing");
    expect(tile("Documents ready").getAttribute("href")).toBe("/admin/documents?status=ready");
    expect(screen.getByRole("link", { name: "Review failed" }).getAttribute("href")).toBe("/admin/documents?status=failed");
    expect(screen.getByRole("link", { name: "View processing" }).getAttribute("href")).toBe("/admin/documents?status=processing");
    expect(screen.getByRole("link", { name: "View re-index list" }).getAttribute("href")).toBe("/admin/documents?status=reindex");
    expect(screen.getByText(/2 need re-indexing because the embedding model changed/)).toBeTruthy();
  });

  it("colours the failed and processing numbers only when something needs attention", async () => {
    apiMock.stats.mockResolvedValue(stats({ documents: { total: 4, ready: 3, failed: 1, chunks: 30, bytes: 4096 } }));
    const view = renderDashboard();
    await screen.findByText("3 of 4 documents are ready for AI search");
    expect(valueEl("Failed").className).toContain("text-red-700");

    cleanup();
    apiMock.stats.mockResolvedValue(stats({ documents: { total: 4, ready: 4, failed: 0, chunks: 30, bytes: 4096 } }));
    view.unmount();
    renderDashboard();
    await screen.findByText("All 4 documents are ready for AI search");
    expect(valueEl("Failed").className).not.toContain("text-red-700");
    expect(tile("Failed").textContent).toContain("Nothing failed");
    expect(screen.getByText(/30 searchable passages across 4\.0 KB of files/)).toBeTruthy();
    // Nothing to fix: no "what to do" links in the readiness card.
    expect(screen.queryByRole("link", { name: "Review failed" })).toBeNull();
  });

  it("does not link into Documents when the Documents module is off", async () => {
    apiMock.stats.mockResolvedValue(stats({ documents: { total: 4, ready: 3, failed: 1, chunks: 30, bytes: 4096 } }));
    renderDashboard({ documents: false });
    await screen.findByText("3 of 4 documents are ready for AI search");
    expect(tile("Failed").getAttribute("href")).toBeNull();
    expect(screen.queryByRole("link", { name: "Review failed" })).toBeNull();
    expect(apiMock.listDocuments).not.toHaveBeenCalled();
    expect(screen.queryByText("Recent documents")).toBeNull();
  });
});

describe("A brand-new workspace", () => {
  it("shows zeros, one clear next step, and empty states instead of blank panels", async () => {
    apiMock.stats.mockResolvedValue(stats());
    renderDashboard();

    expect(await screen.findByText("Add your first document")).toBeTruthy();
    expect(tileValue("Documents ready")).toBe("0");
    expect(tileValue("Searchable passages")).toBe("0");
    expect(tileValue("Conversations")).toBe("0");
    expect(screen.getByText("No conversations yet")).toBeTruthy();
    expect(screen.getByText("Upload a document first, then ask a question about it.")).toBeTruthy();
    expect(screen.getByText("No documents yet")).toBeTruthy();
    // No progress bar to fill when there is nothing to index.
    expect(screen.queryByRole("progressbar")).toBeNull();

    // The one next step opens the upload dialog right here.
    fireEvent.click(screen.getAllByRole("button", { name: /Upload documents/ })[0]!);
    expect(screen.getByRole("dialog", { name: "Upload files (stub)" })).toBeTruthy();
  });

  it("tells a person who may not upload to ask an administrator", async () => {
    apiMock.me.mockResolvedValue(session("viewer"));
    apiMock.stats.mockResolvedValue(stats());
    renderDashboard();
    expect(await screen.findByText(/Ask an administrator to upload some/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("button", { name: /Upload documents/ })).toBeNull());
  });
});

describe("AI status", () => {
  it("shows the provider, model and embedding model when the AI is ready", async () => {
    apiMock.stats.mockResolvedValue(stats({ documents: { total: 1, ready: 1, failed: 0, chunks: 3, bytes: 10 }, activeProvider: "openai", activeModel: "gpt-test-1", embeddingModel: "embed-x" }));
    renderDashboard();
    const card = (await screen.findByText("AI status")).closest("section") as HTMLElement;
    expect(within(card).getByText("OpenAI")).toBeTruthy();
    expect(within(card).getByText("gpt-test-1")).toBeTruthy();
    expect(within(card).getByText("embed-x")).toBeTruthy();
    expect(within(card).getByText("Ready")).toBeTruthy();
    expect(screen.queryByText(/is not fully configured/)).toBeNull();
    expect(within(card).getByRole("link", { name: "AI Model Settings" }).getAttribute("href")).toBe("/admin/ai-models");
  });

  it("warns, with a link to AI Model Settings, when the active provider is not ready", async () => {
    apiMock.stats.mockResolvedValue(stats({ documents: { total: 1, ready: 1, failed: 0, chunks: 3, bytes: 10 }, activeProviderReady: false, activeProvider: "anthropic" }));
    renderDashboard();
    const warning = await screen.findByText(/Anthropic Claude is not fully configured, so chat can't answer yet\./);
    expect(within(warning.closest("[role=status]") as HTMLElement).getByRole("link", { name: "Open AI Model Settings" }).getAttribute("href")).toBe("/admin/ai-models");
    expect(screen.getByText("Not ready")).toBeTruthy();
  });

  it("does not link to AI Model Settings when that module is off", async () => {
    apiMock.stats.mockResolvedValue(stats({ activeProviderReady: false }));
    renderDashboard({ ai_model_settings: false });
    expect(await screen.findByText(/is not fully configured/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: /AI Model Settings/ })).toBeNull();
  });
});

describe("Workspace, shortcuts and recent activity", () => {
  it("names the workspace and the person's role", async () => {
    apiMock.me.mockResolvedValue(session("admin", "Acme Clinic"));
    apiMock.stats.mockResolvedValue(stats());
    renderDashboard();
    const card = (await screen.findByText("Workspace")).closest("section") as HTMLElement;
    await waitFor(() => expect(within(card).getByText("Acme Clinic")).toBeTruthy());
    expect(within(card).getByText("Administrator")).toBeTruthy();
    expect(within(card).getByText("owner@demo.test")).toBeTruthy();
  });

  it("offers only the shortcuts the person's features and permissions allow", async () => {
    apiMock.stats.mockResolvedValue(stats({ documents: { total: 1, ready: 1, failed: 0, chunks: 3, bytes: 10 } }));
    apiMock.me.mockResolvedValue(session("owner"));
    renderDashboard({ sync_integrations: true });
    const shortcuts = (await screen.findByText("Shortcuts")).closest("section") as HTMLElement;
    await waitFor(() => expect(within(shortcuts).getByText("Connect a source")).toBeTruthy());
    for (const name of ["Open chat", "Upload documents", "Manage documents", "Connect a source"]) expect(within(shortcuts).getByText(name)).toBeTruthy();
    expect(within(shortcuts).queryByText("Record a consultation")).toBeNull();
    expect(within(shortcuts).getByText("Open chat").closest("a")!.getAttribute("href")).toBe("/chat");
    expect(within(shortcuts).getByText("Connect a source").closest("a")!.getAttribute("href")).toBe("/admin/integrations");

    cleanup();
    apiMock.me.mockResolvedValue(session("viewer"));
    renderDashboard({ chat: false, sync_integrations: true });
    const viewerShortcuts = (await screen.findByText("Shortcuts")).closest("section") as HTMLElement;
    await waitFor(() => expect(within(viewerShortcuts).queryByText("Upload documents")).toBeNull());
    expect(within(viewerShortcuts).queryByText("Open chat")).toBeNull(); // Chat module off
    expect(within(viewerShortcuts).queryByText("Connect a source")).toBeNull(); // a viewer cannot manage integrations
    expect(within(viewerShortcuts).getByText("Manage documents")).toBeTruthy();
  });

  it("lists recent conversations (each opens that conversation in Chat) and recent documents (each opens its details)", async () => {
    apiMock.stats.mockResolvedValue(stats({ documents: { total: 2, ready: 2, failed: 0, chunks: 14, bytes: 4096 }, conversations: 2 }));
    apiMock.listConversations.mockResolvedValue([
      conversation("c-old", "Older question", "2026-12-01T10:00:00.000Z", 2),
      conversation("c-new", "Newest question about rosacea", "2026-12-11T10:00:00.000Z", 4),
    ]);
    apiMock.listDocuments.mockResolvedValue([doc("d1", "Older.pdf", { createdAt: "2026-10-01T10:00:00.000Z" }), doc("d2", "Newer.pdf", { createdAt: "2026-10-09T10:00:00.000Z" })]);
    renderDashboard();

    const chats = (await screen.findByText("Recent conversations")).closest("section") as HTMLElement;
    const chatLinks = within(chats).getAllByRole("link").filter((a) => a.getAttribute("href")?.startsWith("/chat?conversation="));
    expect(chatLinks.map((a) => a.getAttribute("href"))).toEqual(["/chat?conversation=c-new", "/chat?conversation=c-old"]); // newest first
    expect(chatLinks[0]!.textContent).toContain("Newest question about rosacea");
    expect(chatLinks[0]!.textContent).toContain("4 messages");

    const docs = (screen.getByText("Recent documents")).closest("section") as HTMLElement;
    const docLinks = within(docs).getAllByRole("link").filter((a) => a.getAttribute("href")?.startsWith("/admin/documents?doc="));
    expect(docLinks.map((a) => a.getAttribute("href"))).toEqual(["/admin/documents?doc=d2", "/admin/documents?doc=d1"]);
    expect(docLinks[0]!.textContent).toContain("Indexed"); // a status for every document
  });

  it("still shows the page when one of the recent lists cannot be loaded", async () => {
    apiMock.stats.mockResolvedValue(stats({ documents: { total: 1, ready: 1, failed: 0, chunks: 3, bytes: 10 } }));
    apiMock.listConversations.mockRejectedValue(new Error("boom"));
    renderDashboard();
    expect(await screen.findByText("Conversations could not be loaded right now.")).toBeTruthy();
    expect(screen.getByText("Your document is ready for AI search")).toBeTruthy();
  });
});

describe("Loading and errors", () => {
  it("shows a skeleton, announced as loading, until the numbers arrive", async () => {
    let release!: (s: ReturnType<typeof stats>) => void;
    apiMock.stats.mockReturnValue(new Promise((resolve) => (release = resolve)));
    renderDashboard();
    expect(screen.getByRole("status").textContent).toContain("Loading the dashboard");
    expect(document.querySelectorAll(".skeleton").length).toBeGreaterThan(10);
    release(stats());
    await screen.findByText("Add your first document");
    expect(document.querySelectorAll(".skeleton").length).toBe(0);
  });

  it("says what went wrong and lets the person try again", async () => {
    apiMock.stats.mockRejectedValueOnce(new Error("Could not reach the server.")).mockResolvedValue(stats({ documents: { total: 2, ready: 2, failed: 0, chunks: 9, bytes: 100 } }));
    renderDashboard();
    expect(await screen.findByText("The dashboard could not be loaded.")).toBeTruthy();
    expect(screen.getByText("Could not reach the server.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("All 2 documents are ready for AI search")).toBeTruthy();
    expect(screen.queryByText("The dashboard could not be loaded.")).toBeNull();
  });
});

describe("relativeTime", () => {
  const now = Date.parse("2026-12-12T12:00:00.000Z");
  it("reads like a person would say it", () => {
    expect(relativeTime("2026-12-12T11:59:50.000Z", now)).toBe("just now");
    expect(relativeTime("2026-12-12T11:30:00.000Z", now)).toBe("30 min ago");
    expect(relativeTime("2026-12-12T07:00:00.000Z", now)).toBe("5 h ago");
    expect(relativeTime("2026-12-11T10:00:00.000Z", now)).toBe("yesterday");
    expect(relativeTime("2026-12-09T12:00:00.000Z", now)).toBe("3 days ago");
    expect(relativeTime("2026-10-01T12:00:00.000Z", now)).toMatch(/2026/);
    expect(relativeTime("not a date", now)).toBe("");
  });
});
