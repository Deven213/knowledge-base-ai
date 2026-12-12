// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentDTO } from "@/lib/types";
import { doc, failedDoc } from "./documents-ui-fixtures";

interface PendingUpload {
  file: File;
  onProgress: (percent: number) => void;
  resolve: (d: DocumentDTO | null) => void;
  reject: (e: unknown) => void;
}
const uploads = vi.hoisted(() => [] as PendingUpload[]);
const apiMock = vi.hoisted(() => ({ uploadDocumentWithProgress: vi.fn() }));
vi.mock("@/lib/api", () => ({ api: apiMock }));

import { UploadDialog } from "@/components/admin/UploadDialog";

const file = (name: string, size = 2048) => new File(["x".repeat(size)], name, { type: "application/octet-stream", lastModified: 1 });
const fileInput = () => document.querySelector('input[type="file"]') as HTMLInputElement;
const add = (...files: File[]) => fireEvent.change(fileInput(), { target: { files } });
const row = (name: string) => screen.getByText(name).closest("li") as HTMLElement;
const uploadButton = () => screen.getByRole("button", { name: /^Upload( \d+ files?| files)$|Uploading…/ }) as HTMLButtonElement;

function renderDialog() {
  const onClose = vi.fn();
  const onUploaded = vi.fn();
  render(<UploadDialog open onClose={onClose} onUploaded={onUploaded} />);
  return { onClose, onUploaded };
}

beforeEach(() => {
  vi.clearAllMocks();
  uploads.length = 0;
  apiMock.uploadDocumentWithProgress.mockImplementation(
    (f: File, onProgress: (p: number) => void) => new Promise<DocumentDTO | null>((resolve, reject) => uploads.push({ file: f, onProgress, resolve, reject })),
  );
});
afterEach(cleanup);

describe("the drop area", () => {
  it("is a real button (reachable and usable from the keyboard) that opens the file picker, and the picker only offers document types", () => {
    renderDialog();
    const area = screen.getByRole("button", { name: /Choose files to upload/ });
    expect(area.tagName).toBe("BUTTON");
    expect(area.getAttribute("aria-describedby")).toBeTruthy();
    expect(document.getElementById(area.getAttribute("aria-describedby")!)!.textContent).toMatch(/PDF, Word \(DOCX\), text \(TXT, MD\), CSV, Excel \(XLSX\) or PowerPoint \(PPTX\)/);
    const click = vi.spyOn(fileInput(), "click").mockImplementation(() => undefined);
    fireEvent.click(area);
    expect(click).toHaveBeenCalledTimes(1);
    expect(fileInput().accept).toBe(".pdf,.docx,.txt,.md,.markdown,.csv,.xlsx,.pptx");
    expect(fileInput().multiple).toBe(true);
  });

  it("accepts files dropped on it", () => {
    renderDialog();
    fireEvent.drop(screen.getByRole("button", { name: /Choose files to upload/ }), { dataTransfer: { files: [file("dropped.pdf")] } });
    expect(row("dropped.pdf").textContent).toContain("Waiting");
  });
});

describe("what can be added", () => {
  it("queues supported files as Waiting, with their size, and counts them on the button", () => {
    renderDialog();
    add(file("a.pdf", 2048), file("b.docx", 3 * 1024 * 1024));
    expect(row("a.pdf").textContent).toContain("Waiting · 2.0 KB");
    expect(row("b.docx").textContent).toContain("Waiting · 3.00 MB");
    expect(uploadButton().textContent).toBe("Upload 2 files");
    expect(screen.queryByRole("status")).toBeNull(); // no summary until something starts
  });

  it("rejects a file of the wrong type, an empty file and a duplicate, each with a clear message, and never sends them", () => {
    renderDialog();
    add(file("setup.exe"), file("notes"), file("empty.pdf", 0), file("a.pdf"));
    add(file("a.pdf")); // the same file again

    expect(row("setup.exe").textContent).toContain("Not added · EXE files are not supported. Use PDF, Word (DOCX), text (TXT, MD), CSV, Excel (XLSX) or PowerPoint (PPTX).");
    expect(row("notes").textContent).toContain("Not added · This kind of file is not supported.");
    expect(row("empty.pdf").textContent).toContain("Not added · The file is empty.");
    expect(screen.getAllByText(/Not added · This file is already in the list\./)).toHaveLength(1);
    expect(uploadButton().textContent).toBe("Upload 1 file"); // only a.pdf can be sent

    fireEvent.click(uploadButton());
    expect(uploads.map((u) => u.file.name)).toEqual(["a.pdf"]);
  });

  it("lets the person remove a queued file or a rejected one before uploading", () => {
    renderDialog();
    add(file("a.pdf"), file("b.pdf"), file("bad.exe"));
    fireEvent.click(screen.getByRole("button", { name: "Remove a.pdf" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove bad.exe" }));
    expect(screen.queryByText("a.pdf")).toBeNull();
    expect(screen.queryByText("bad.exe")).toBeNull();
    expect(uploadButton().textContent).toBe("Upload 1 file");
    fireEvent.click(uploadButton());
    expect(uploads.map((u) => u.file.name)).toEqual(["b.pdf"]);
  });
});

describe("progress", () => {
  it("goes Waiting → Uploading NN% → Processing… → Ready, one file at a time, calling onUploaded after each", async () => {
    const { onUploaded } = renderDialog();
    add(file("a.pdf"), file("b.pdf"));
    fireEvent.click(uploadButton());

    // The first file is sending; the second waits its turn and has not been sent.
    expect(uploads.map((u) => u.file.name)).toEqual(["a.pdf"]);
    expect(row("a.pdf").textContent).toContain("Uploading 0%");
    expect(row("b.pdf").textContent).toContain("Waiting");
    expect(uploadButton().textContent).toBe("Uploading…");

    act(() => uploads[0]!.onProgress(40));
    expect(row("a.pdf").textContent).toContain("Uploading 40%");
    const bar = within(row("a.pdf")).getByRole("progressbar", { name: "Uploading a.pdf" });
    expect(bar.getAttribute("aria-valuenow")).toBe("40");

    // Every byte is with the server: it now reads and indexes the file, which takes a while and has no percentage.
    act(() => uploads[0]!.onProgress(100));
    expect(row("a.pdf").textContent).toContain("Processing…");
    expect(row("a.pdf").textContent).not.toContain("Uploading");
    const working = within(row("a.pdf")).getByRole("progressbar", { name: "Processing a.pdf" });
    expect(working.getAttribute("aria-valuenow")).toBeNull(); // indeterminate
    // A late progress event never moves a file backwards.
    act(() => uploads[0]!.onProgress(60));
    expect(row("a.pdf").textContent).toContain("Processing…");

    await act(async () => uploads[0]!.resolve(doc("d1", "a.pdf", { chunkCount: 7 })));
    expect(row("a.pdf").textContent).toContain("Ready · indexed into 7 passages");
    expect(onUploaded).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status").textContent).toBe("1 of 2 ready, 1 in progress");

    // Now the second file goes.
    expect(uploads.map((u) => u.file.name)).toEqual(["a.pdf", "b.pdf"]);
    expect(row("b.pdf").textContent).toContain("Uploading 0%");
    await act(async () => uploads[1]!.resolve(doc("d2", "b.pdf", { chunkCount: 1 })));
    expect(row("b.pdf").textContent).toContain("Ready · indexed into 1 passage");
    expect(onUploaded).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status").textContent).toBe("2 of 2 ready");
    expect(screen.getByRole("button", { name: "Done" })).toBeTruthy();
  });

  it("shows why a file failed, and keeps an overall summary of how many are ready, failed, in progress and waiting", async () => {
    renderDialog();
    add(file("a.pdf"), file("b.pdf"), file("c.pdf"), file("d.pdf"), file("e.pdf"));
    fireEvent.click(uploadButton());
    await act(async () => uploads[0]!.resolve(doc("1", "a.pdf")));
    await act(async () => uploads[1]!.resolve(failedDoc("2", "b.pdf", "No selectable text found in this PDF.")));
    await act(async () => uploads[2]!.reject(new Error("File is too large. The limit is 20 MB.")));
    expect(row("b.pdf").textContent).toContain("Failed · No selectable text found in this PDF.");
    expect(row("c.pdf").textContent).toContain("Failed · File is too large. The limit is 20 MB.");
    expect(screen.getByRole("status").textContent).toBe("1 of 5 ready, 2 failed, 1 in progress, 1 waiting");
    await act(async () => uploads[3]!.resolve(doc("4", "d.pdf")));
    await act(async () => uploads[4]!.resolve(doc("5", "e.pdf")));
    expect(screen.getByRole("status").textContent).toBe("3 of 5 ready, 2 failed");
  });

  it("a failed response without a reason still says something, and Retry sends only the failed files again", async () => {
    const { onUploaded } = renderDialog();
    add(file("a.pdf"), file("b.pdf"));
    fireEvent.click(uploadButton());
    await act(async () => uploads[0]!.resolve(doc("1", "a.pdf")));
    await act(async () => uploads[1]!.resolve(null));
    expect(row("b.pdf").textContent).toContain("Failed · Processing failed");

    fireEvent.click(screen.getByRole("button", { name: "Retry 1 failed" }));
    expect(uploads.map((u) => u.file.name)).toEqual(["a.pdf", "b.pdf", "b.pdf"]); // a.pdf is not sent again
    expect(row("b.pdf").textContent).toContain("Uploading 0%");
    await act(async () => uploads[2]!.resolve(doc("2", "b.pdf")));
    expect(screen.getByRole("status").textContent).toBe("2 of 2 ready");
    expect(onUploaded).toHaveBeenCalledTimes(3);
  });

  it("a queued file can still be removed while another is uploading, and is then never sent", async () => {
    renderDialog();
    add(file("a.pdf"), file("b.pdf"), file("c.pdf"));
    fireEvent.click(uploadButton());
    fireEvent.click(screen.getByRole("button", { name: "Remove b.pdf" }));
    // The one being sent cannot be removed.
    expect(screen.queryByRole("button", { name: "Remove a.pdf" })).toBeNull();
    await act(async () => uploads[0]!.resolve(doc("1", "a.pdf")));
    expect(uploads.map((u) => u.file.name)).toEqual(["a.pdf", "c.pdf"]);
    await act(async () => uploads[1]!.resolve(doc("3", "c.pdf")));
    expect(screen.getByRole("status").textContent).toBe("2 of 2 ready");
  });
});

describe("closing", () => {
  it("cannot be cancelled or closed while a file is being sent, and Done closes it afterwards", async () => {
    const { onClose } = renderDialog();
    add(file("a.pdf"));
    fireEvent.click(uploadButton());

    expect((screen.getByRole("button", { name: "Cancel" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: /Choose files to upload/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => uploads[0]!.resolve(doc("1", "a.pdf")));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("Cancel before uploading closes without sending anything", () => {
    const { onClose } = renderDialog();
    add(file("a.pdf"));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(apiMock.uploadDocumentWithProgress).not.toHaveBeenCalled();
  });
});
