// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FeatureKey } from "@/lib/features";
import type { DocumentDTO } from "@/lib/types";
import { availability, doc, failedDoc, manyDocs, processingDoc, session, staleDoc } from "./documents-ui-fixtures";

const apiMock = vi.hoisted(() => ({
  listDocuments: vi.fn(),
  deleteDocument: vi.fn(),
  clearFailedDocuments: vi.fn(),
  me: vi.fn(),
}));
const navMock = vi.hoisted(() => ({ push: vi.fn(), params: new URLSearchParams() }));
vi.mock("@/lib/api", () => ({ api: apiMock }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: navMock.push, back: vi.fn() }),
  usePathname: () => "/admin/documents",
  useSearchParams: () => navMock.params,
}));
vi.mock("@/components/admin/UploadDialog", () => ({
  UploadDialog: ({ open }: { open: boolean }) => (open ? <div role="dialog" aria-label="Upload files (stub)" /> : null),
}));

import { FeatureProvider } from "@/components/features/FeatureProvider";
import DocumentsPage from "@/app/admin/documents/page";
import { countStates, filterDocuments, sortDocuments } from "@/components/documents/model";

function renderPage(features: Partial<Record<FeatureKey, boolean>> = {}) {
  return render(
    <FeatureProvider availability={availability(features)}>
      <DocumentsPage />
    </FeatureProvider>,
  );
}

/** The loaded page, with the rows' names in the order they are shown. */
async function loaded(docs: DocumentDTO[], features: Partial<Record<FeatureKey, boolean>> = {}) {
  apiMock.listDocuments.mockResolvedValue(docs);
  renderPage(features);
  await screen.findByRole("group", { name: "Filter by status" });
}
const names = () => within(screen.getByRole("table")).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("button")[0]!.textContent);
const chip = (label: string) => within(screen.getByRole("group", { name: "Filter by status" })).getByRole("button", { name: new RegExp(`^${label}\\b`) });
const footer = () => screen.getByRole("navigation", { name: "Pagination" }).textContent ?? "";
const setSearch = (value: string) => fireEvent.change(screen.getByPlaceholderText("Search files..."), { target: { value } });
/** A dialog has a Close icon in its header and, in the details view, a Close button in its footer: use the footer one. */
const closeDialog = (dialog: HTMLElement) => fireEvent.click(within(dialog).getAllByRole("button", { name: "Close" }).at(-1)!);
const setSort = (value: string) => fireEvent.change(screen.getByRole("combobox", { name: "Sort documents by" }), { target: { value } });

beforeEach(() => {
  vi.clearAllMocks();
  navMock.params = new URLSearchParams();
  apiMock.me.mockResolvedValue(session("owner"));
  apiMock.deleteDocument.mockResolvedValue(undefined);
  // The confirm dialog is ours: a native one must never be used (embedded browsers do not show it).
  vi.spyOn(window, "confirm").mockImplementation(() => {
    throw new Error("native confirm() must not be used");
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const MIXED = () => [
  doc("r1", "Alpha guide.pdf"),
  doc("r2", "Beta notes.pdf"),
  failedDoc("f1", "Broken scan.pdf", "No selectable text found in this PDF."),
  processingDoc("p1", "Busy upload.pdf"),
  staleDoc("s1", "Old index.pdf"),
];

describe("status summary and filters", () => {
  it("counts documents per status, says how many are ready for AI search, and shows a status for every row", async () => {
    await loaded(MIXED());
    expect(screen.getByText("2 of 5 documents are ready for AI search.")).toBeTruthy();
    expect(chip("All").textContent).toContain("5");
    expect(chip("Indexed").textContent).toContain("2");
    expect(chip("Processing").textContent).toContain("1");
    expect(chip("Failed").textContent).toContain("1");
    expect(chip("Re-index needed").textContent).toContain("1");

    const rows = within(screen.getByRole("table")).getAllByRole("row").slice(1);
    const statusOf = (rowName: string) => {
      const row = rows.find((r) => r.textContent?.includes(rowName))!;
      return ["Indexed", "Processing", "Failed", "Re-index needed"].filter((s) => within(row).queryByText(s) !== null);
    };
    expect(statusOf("Alpha guide.pdf")).toEqual(["Indexed"]); // healthy rows are labelled too, not just the broken ones
    expect(statusOf("Beta notes.pdf")).toEqual(["Indexed"]);
    expect(statusOf("Broken scan.pdf")).toEqual(["Failed"]);
    expect(statusOf("Busy upload.pdf")).toEqual(["Processing"]);
    expect(statusOf("Old index.pdf")).toEqual(["Re-index needed"]);
  });

  it("says so when every document is ready", async () => {
    await loaded([doc("a", "A.pdf"), doc("b", "B.pdf")]);
    expect(screen.getByText("All 2 documents are ready for AI search.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Clear \d+ failed$/ })).toBeNull();
  });

  it("a chip filters the list, and is announced as pressed", async () => {
    await loaded(MIXED());
    fireEvent.click(chip("Failed"));
    expect(chip("Failed").getAttribute("aria-pressed")).toBe("true");
    expect(chip("All").getAttribute("aria-pressed")).toBe("false");
    expect(names()).toEqual(["Broken scan.pdf"]);
    expect(footer()).toContain("Showing 1–1 of 1 matching");

    fireEvent.click(chip("Processing"));
    expect(names()).toEqual(["Busy upload.pdf"]);
    fireEvent.click(chip("Re-index needed"));
    expect(names()).toEqual(["Old index.pdf"]);
    fireEvent.click(chip("Indexed"));
    expect(names().sort()).toEqual(["Alpha guide.pdf", "Beta notes.pdf"]);
    fireEvent.click(chip("All"));
    expect(names()).toHaveLength(5);
  });

  it.each([
    ["failed", ["Broken scan.pdf"]],
    ["processing", ["Busy upload.pdf"]],
    ["reindex", ["Old index.pdf"]],
  ])("opens already filtered from ?status=%s", async (status, expected) => {
    navMock.params = new URLSearchParams({ status });
    await loaded(MIXED());
    expect(names()).toEqual(expected);
  });

  it("ignores an unknown ?status= value", async () => {
    navMock.params = new URLSearchParams({ status: "bogus" });
    await loaded(MIXED());
    expect(names()).toHaveLength(5);
  });

  it("explains a failed document in plain words with a way to delete it right there", async () => {
    await loaded(MIXED());
    expect(screen.getByText("Couldn't be indexed: No selectable text found in this PDF.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete Broken scan.pdf" })).toBeTruthy();
    expect(screen.getByText(/Embedding model changed\. Delete and re-upload it to make it searchable\./)).toBeTruthy();
  });
});

describe("search, sort and pagination", () => {
  it("searches by file name together with the status filter", async () => {
    await loaded(MIXED());
    setSearch("b");
    // "Beta notes", "Broken scan", "Busy upload" contain a b; "Alpha guide" has none... and "Old index" has b? no.
    expect(names().sort()).toEqual(["Beta notes.pdf", "Broken scan.pdf", "Busy upload.pdf"]);
    fireEvent.click(chip("Failed"));
    expect(names()).toEqual(["Broken scan.pdf"]);
    setSearch("zzz");
    expect(screen.getByText("No matching documents")).toBeTruthy();
  });

  it("sorts by newest, oldest, name, size and pages", async () => {
    const docs = [
      doc("a", "Charlie.pdf", { createdAt: "2026-10-02T10:00:00.000Z", sizeBytes: 300, pageCount: 3 }),
      doc("b", "alpha.pdf", { createdAt: "2026-10-03T10:00:00.000Z", sizeBytes: 100, pageCount: 30 }),
      doc("c", "Bravo.pdf", { createdAt: "2026-10-01T10:00:00.000Z", sizeBytes: 200, pageCount: null }),
    ];
    await loaded(docs);
    expect(names()).toEqual(["alpha.pdf", "Charlie.pdf", "Bravo.pdf"]); // newest first is the default
    setSort("oldest");
    expect(names()).toEqual(["Bravo.pdf", "Charlie.pdf", "alpha.pdf"]);
    setSort("name");
    expect(names()).toEqual(["alpha.pdf", "Bravo.pdf", "Charlie.pdf"]); // case-insensitive
    setSort("size");
    expect(names()).toEqual(["Charlie.pdf", "Bravo.pdf", "alpha.pdf"]);
    setSort("pages");
    expect(names()).toEqual(["alpha.pdf", "Charlie.pdf", "Bravo.pdf"]); // a document without a page count goes last
  });

  it("shows 25 per page with a Showing x–y of N footer and Previous / Next", async () => {
    await loaded(manyDocs(60));
    expect(footer()).toContain("Showing 1–25 of 60");
    expect(names()).toHaveLength(25);
    expect(names()[0]).toBe("Doc 60.pdf"); // newest first
    const prev = screen.getByRole("button", { name: /Previous/ }) as HTMLButtonElement;
    const next = screen.getByRole("button", { name: /Next/ }) as HTMLButtonElement;
    expect(prev.disabled).toBe(true);
    expect(screen.getByText("Page 1 of 3")).toBeTruthy();

    fireEvent.click(next);
    expect(footer()).toContain("Showing 26–50 of 60");
    expect(names()[0]).toBe("Doc 35.pdf");
    expect(prev.disabled).toBe(false);

    fireEvent.click(next);
    expect(footer()).toContain("Showing 51–60 of 60");
    expect(names()).toHaveLength(10);
    expect(next.disabled).toBe(true);

    fireEvent.click(prev);
    expect(footer()).toContain("Showing 26–50 of 60");
  });

  it("goes back to page 1 when the search, filter or sort changes, and has no pager for a short list", async () => {
    await loaded(manyDocs(60));
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(footer()).toContain("Showing 26–50 of 60");
    setSearch("Doc 1");
    expect(footer()).toContain("Showing 1–10 of 10 matching"); // Doc 10 … Doc 19
    expect(screen.queryByRole("button", { name: /Next/ })).toBeNull();
  });
});

describe("model helpers", () => {
  it("count, filter and sort without touching the input", () => {
    const docs = MIXED();
    const copy = JSON.stringify(docs);
    expect(countStates(docs)).toEqual({ all: 5, ready: 2, processing: 1, failed: 1, reindex: 1 });
    expect(filterDocuments(docs, "  ALPHA ", "all").map((d) => d.id)).toEqual(["r1"]);
    expect(filterDocuments(docs, "", "reindex").map((d) => d.id)).toEqual(["s1"]);
    expect(sortDocuments(docs, "name").map((d) => d.filename)[0]).toBe("Alpha guide.pdf");
    expect(JSON.stringify(docs)).toBe(copy);
  });
});

describe("details view", () => {
  it("opens from the file name with the facts, what the status means, and the actions", async () => {
    await loaded([
      doc("r1", "Alpha guide.pdf", { sizeBytes: 5 * 1024 * 1024, pageCount: 12, chunkCount: 34, createdAt: "2026-10-08T10:00:00.000Z" }),
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Alpha guide.pdf" }));
    const dialog = screen.getByRole("dialog", { name: "Document details" });
    expect(within(dialog).getByRole("heading", { name: "Alpha guide.pdf" })).toBeTruthy();
    expect(within(dialog).getByText("Indexed")).toBeTruthy();
    expect(within(dialog).getByText("The AI can search this document and cite it in answers.")).toBeTruthy();
    expect(within(dialog).getByText("PDF")).toBeTruthy();
    expect(within(dialog).getByText("5.00 MB")).toBeTruthy();
    expect(within(dialog).getByText("12")).toBeTruthy();
    expect(within(dialog).getByText("34")).toBeTruthy();
    expect(within(dialog).getByText(/The original file is not kept/)).toBeTruthy();
    // There is no download: the backend does not store the original.
    expect(within(dialog).queryByText(/download/i)).toBeNull();

    fireEvent.click(within(dialog).getByRole("button", { name: /Chat with this document/ }));
    expect(navMock.push).toHaveBeenCalledWith("/chat?source=document:r1");

    closeDialog(dialog);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("explains Re-index needed, shows a failed document's error, and links to a web source", async () => {
    await loaded([
      staleDoc("s1", "Old index.pdf"),
      failedDoc("f1", "Broken scan.pdf", "The file is password protected."),
      doc("w1", "Pricing page", { source: { type: "website", url: "https://example.com/pricing", integrationId: "i1" }, mimeType: "text/html" }),
    ]);

    fireEvent.click(screen.getByRole("button", { name: "Old index.pdf" }));
    let dialog = screen.getByRole("dialog", { name: "Document details" });
    expect(within(dialog).getByText(/indexed with a different embedding model than the one in use now/)).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: /Chat with/ })).toBeNull(); // not searchable, so no chat shortcut
    closeDialog(dialog);

    fireEvent.click(screen.getByRole("button", { name: "Broken scan.pdf" }));
    dialog = screen.getByRole("dialog", { name: "Document details" });
    expect(within(dialog).getByRole("alert").textContent).toBe("Couldn't be indexed: The file is password protected.");
    closeDialog(dialog);

    fireEvent.click(screen.getByRole("button", { name: "Pricing page" }));
    dialog = screen.getByRole("dialog", { name: "Document details" });
    const source = within(dialog).getByRole("link", { name: /Open on Website/ });
    expect(source.getAttribute("href")).toBe("https://example.com/pricing");
    expect(source.getAttribute("rel")).toContain("noopener");
    expect(within(dialog).getByRole("button", { name: /Chat with example\.com/ })).toBeTruthy();
  });

  it("hides the chat action when the Chat module is off", async () => {
    await loaded([doc("r1", "Alpha guide.pdf")], { chat: false });
    fireEvent.click(screen.getByRole("button", { name: "Alpha guide.pdf" }));
    expect(within(screen.getByRole("dialog")).queryByRole("button", { name: /Chat with/ })).toBeNull();
  });

  it("opens straight from ?doc=<id> (the dashboard's recent documents link)", async () => {
    navMock.params = new URLSearchParams({ doc: "r2" });
    await loaded([doc("r1", "Alpha guide.pdf"), doc("r2", "Beta notes.pdf")]);
    expect(within(screen.getByRole("dialog", { name: "Document details" })).getByRole("heading", { name: "Beta notes.pdf" })).toBeTruthy();
  });

  it("the row menu has View details, Chat and Delete (and no Chat for a document that is not searchable)", async () => {
    await loaded([doc("r1", "Alpha guide.pdf"), failedDoc("f1", "Broken scan.pdf")]);
    fireEvent.click(screen.getByRole("button", { name: "Actions for Alpha guide.pdf" }));
    const menu = screen.getByRole("menu");
    expect(within(menu).getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["View details", "Chat with this document", "Delete"]);
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Chat with this document" }));
    expect(navMock.push).toHaveBeenCalledWith("/chat?source=document:r1");

    fireEvent.click(screen.getByRole("button", { name: "Actions for Broken scan.pdf" }));
    expect(within(screen.getByRole("menu")).getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["View details", "Delete"]);
  });
});

describe("deleting one document", () => {
  it("asks in our own dialog, names the file, and deletes only after the person confirms", async () => {
    await loaded([doc("r1", "Alpha guide.pdf"), doc("r2", "Beta notes.pdf")]);
    fireEvent.click(screen.getByRole("button", { name: "Actions for Alpha guide.pdf" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));

    const dialog = screen.getByRole("dialog", { name: "Delete this document?" });
    expect(dialog.textContent).toContain("Alpha guide.pdf");
    expect(dialog.textContent).toContain("Its index will be removed and it will no longer be used for answers.");
    expect(apiMock.deleteDocument).not.toHaveBeenCalled();
    expect(window.confirm).not.toHaveBeenCalled();

    apiMock.listDocuments.mockResolvedValue([doc("r2", "Beta notes.pdf")]);
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(apiMock.deleteDocument).toHaveBeenCalledWith("r1"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByText("Alpha guide.pdf")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("Deleted");
  });

  it("Cancel leaves everything as it was", async () => {
    await loaded([doc("r1", "Alpha guide.pdf")]);
    fireEvent.click(screen.getByRole("button", { name: "Actions for Alpha guide.pdf" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(apiMock.deleteDocument).not.toHaveBeenCalled();
    expect(screen.getByText("Alpha guide.pdf")).toBeTruthy();
  });

  it("shows the server's reason inside the dialog and keeps the document when the delete fails", async () => {
    apiMock.deleteDocument.mockRejectedValue(new Error("You do not have permission to delete documents."));
    await loaded([doc("r1", "Alpha guide.pdf")]);
    fireEvent.click(screen.getByRole("button", { name: "Actions for Alpha guide.pdf" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    expect((await screen.findByRole("alert")).textContent).toBe("You do not have permission to delete documents.");
    expect(screen.getByRole("dialog", { name: "Delete this document?" })).toBeTruthy();
    expect(names()).toEqual(["Alpha guide.pdf"]);
  });

  it("deletes a failed document from its own row and from the details view", async () => {
    await loaded([failedDoc("f1", "Broken scan.pdf")]);
    fireEvent.click(screen.getByRole("button", { name: "Delete Broken scan.pdf" }));
    expect(screen.getByRole("dialog", { name: "Delete this document?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    fireEvent.click(screen.getByRole("button", { name: "Broken scan.pdf" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Document details" })).getByRole("button", { name: "Delete" }));
    // The confirmation opens over the details.
    expect(screen.getAllByRole("dialog")).toHaveLength(2);
    apiMock.listDocuments.mockResolvedValue([]);
    fireEvent.click(within(screen.getByRole("dialog", { name: "Delete this document?" })).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(apiMock.deleteDocument).toHaveBeenCalledWith("f1"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull()); // both close
  });
});

describe("bulk delete", () => {
  const select = (...fileNames: string[]) => fileNames.forEach((n) => fireEvent.click(screen.getByRole("checkbox", { name: `Select ${n}` })));

  it("selects rows, shows the count, and selects all on the page", async () => {
    await loaded(manyDocs(30));
    expect(screen.queryByText(/selected$/)).toBeNull();
    select("Doc 30.pdf", "Doc 29.pdf");
    expect(screen.getByText("2 selected")).toBeTruthy();
    const all = screen.getByRole("checkbox", { name: "Select all documents on this page" }) as HTMLInputElement;
    expect(all.indeterminate).toBe(true);
    fireEvent.click(all);
    expect(screen.getByText("25 selected")).toBeTruthy(); // the page, not all 30
    expect(all.checked).toBe(true);
    fireEvent.click(all);
    expect(screen.queryByText(/selected$/)).toBeNull();

    // A selection does not follow the person to another page.
    select("Doc 30.pdf");
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(screen.queryByText("1 selected")).toBeNull();
  });

  it("confirms with the exact count, then deletes each selected document and refreshes", async () => {
    await loaded(MIXED());
    select("Alpha guide.pdf", "Beta notes.pdf", "Broken scan.pdf");
    fireEvent.click(screen.getByRole("button", { name: "Delete selected" }));

    const dialog = screen.getByRole("dialog", { name: "Delete 3 documents?" });
    expect(dialog.textContent).toContain("Delete 3 selected documents?");
    expect(dialog.textContent).toContain("This cannot be undone.");
    expect(apiMock.deleteDocument).not.toHaveBeenCalled();

    apiMock.listDocuments.mockResolvedValue([processingDoc("p1", "Busy upload.pdf"), staleDoc("s1", "Old index.pdf")]);
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete 3 documents" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(apiMock.deleteDocument.mock.calls.map((c) => c[0]).sort()).toEqual(["f1", "r1", "r2"]);
    expect(names().sort()).toEqual(["Busy upload.pdf", "Old index.pdf"]);
    expect(screen.getByRole("status").textContent).toContain("Deleted 3 documents.");
    expect(screen.queryByText(/selected$/)).toBeNull();
  });

  it("reports a partial failure, keeps the documents that could not be deleted selected, and refreshes", async () => {
    apiMock.deleteDocument.mockImplementation(async (id: string) => {
      if (id === "r2") throw new Error("Document is locked.");
    });
    await loaded(MIXED());
    select("Alpha guide.pdf", "Beta notes.pdf", "Broken scan.pdf");
    fireEvent.click(screen.getByRole("button", { name: "Delete selected" }));
    apiMock.listDocuments.mockResolvedValue([doc("r2", "Beta notes.pdf"), processingDoc("p1", "Busy upload.pdf"), staleDoc("s1", "Old index.pdf")]);
    fireEvent.click(screen.getByRole("button", { name: "Delete 3 documents" }));

    const notice = await screen.findByText(/Deleted 2 of 3 documents\. 1 could not be deleted and is still selected:/);
    const box = notice.closest("[role=status]") as HTMLElement;
    expect(within(box).getByText("Beta notes.pdf: Document is locked.")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(apiMock.deleteDocument).toHaveBeenCalledTimes(3); // it carried on past the failure
    await waitFor(() => expect(names().sort()).toEqual(["Beta notes.pdf", "Busy upload.pdf", "Old index.pdf"]));
    expect((screen.getByRole("checkbox", { name: "Select Beta notes.pdf" }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText("1 selected")).toBeTruthy();

    fireEvent.click(within(box).getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText(/Deleted 2 of 3/)).toBeNull();
  });

  it("keeps the dialog open with the reason when none of them could be deleted", async () => {
    apiMock.deleteDocument.mockRejectedValue(new Error("You do not have permission to delete documents."));
    await loaded([doc("r1", "Alpha guide.pdf"), doc("r2", "Beta notes.pdf")]);
    select("Alpha guide.pdf", "Beta notes.pdf");
    fireEvent.click(screen.getByRole("button", { name: "Delete selected" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete 2 documents" }));
    expect((await screen.findByRole("alert")).textContent).toContain("None of the 2 documents could be deleted. You do not have permission to delete documents.");
    expect(screen.getByRole("dialog", { name: "Delete 2 documents?" })).toBeTruthy();
    expect(names()).toHaveLength(2);
  });
});

describe("permissions", () => {
  it("a viewer can look and chat but not upload, select or delete", async () => {
    apiMock.me.mockResolvedValue(session("viewer"));
    await loaded([doc("r1", "Alpha guide.pdf"), failedDoc("f1", "Broken scan.pdf")]);
    await waitFor(() => expect(screen.queryByRole("button", { name: /Upload files/ })).toBeNull());
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete Broken scan.pdf" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Actions for Alpha guide.pdf" }));
    expect(within(screen.getByRole("menu")).getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["View details", "Chat with this document"]);
  });
});

describe("empty, loading and error states", () => {
  it("an empty workspace says what to do and opens the upload dialog", async () => {
    await loaded([]);
    expect(screen.getByText("No documents yet")).toBeTruthy();
    expect(screen.queryByPlaceholderText("Search files...")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Upload your first file/ }));
    expect(screen.getByRole("dialog", { name: "Upload files (stub)" })).toBeTruthy();
  });

  it("no match offers to clear the filters", async () => {
    await loaded(MIXED());
    fireEvent.click(chip("Failed"));
    setSearch("alpha");
    expect(screen.getByText("No matching documents")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(names()).toHaveLength(5);
    expect(chip("All").getAttribute("aria-pressed")).toBe("true");
    expect((screen.getByPlaceholderText("Search files...") as HTMLInputElement).value).toBe("");
  });

  it("shows a skeleton while loading", async () => {
    let release!: (d: DocumentDTO[]) => void;
    apiMock.listDocuments.mockReturnValue(new Promise((resolve) => (release = resolve)));
    renderPage();
    expect(screen.getByRole("status").textContent).toContain("Loading documents");
    expect(document.querySelectorAll(".skeleton").length).toBeGreaterThan(10);
    await act(async () => release([doc("r1", "Alpha guide.pdf")]));
    expect(document.querySelectorAll(".skeleton").length).toBe(0);
    expect(screen.getByText("Alpha guide.pdf")).toBeTruthy();
  });

  it("says what went wrong when the list cannot be loaded, and Try again loads it", async () => {
    apiMock.listDocuments.mockRejectedValueOnce(new Error("Could not reach the server.")).mockResolvedValue([doc("r1", "Alpha guide.pdf")]);
    renderPage();
    expect(await screen.findByText("Couldn't load your documents")).toBeTruthy();
    expect(screen.getByText("Could not reach the server.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Alpha guide.pdf")).toBeTruthy();
  });
});

describe("on a phone", () => {
  it("shows cards instead of the table: name, facts, status, and the same actions", async () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
    try {
      await loaded(MIXED());
      expect(screen.queryByRole("table")).toBeNull();
      const cards = screen.getAllByRole("listitem");
      expect(cards).toHaveLength(5);
      const broken = cards.find((c) => c.textContent?.includes("Broken scan.pdf"))!;
      expect(within(broken).getByText("Failed")).toBeTruthy();
      expect(within(broken).getByText("Couldn't be indexed: No selectable text found in this PDF.")).toBeTruthy();
      expect(within(broken).getByRole("button", { name: "Delete Broken scan.pdf" })).toBeTruthy();
      expect(screen.getByRole("checkbox", { name: "Select all documents on this page" })).toBeTruthy();
      fireEvent.click(within(broken).getByRole("button", { name: "Broken scan.pdf" }));
      expect(screen.getByRole("dialog", { name: "Document details" })).toBeTruthy();
    } finally {
      window.matchMedia = original;
    }
  });
});
