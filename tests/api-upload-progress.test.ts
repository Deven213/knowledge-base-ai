// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "@/lib/api";
import { loginUrlFor, PASSWORD_CHANGE_PATH } from "@/lib/auth-routes";
import { doc, failedDoc } from "./documents-ui-fixtures";

// `api.uploadDocumentWithProgress` posts the same form as `api.uploadDocument`, but through XMLHttpRequest, because fetch cannot report
// how much of a request body has been sent. jsdom has no real network, so a small fake stands in for the browser's XMLHttpRequest.

class FakeXhr {
  static last: FakeXhr;
  method = "";
  url = "";
  responseType = "";
  body: unknown;
  status = 0;
  responseText = "";
  upload: { onprogress: null | ((e: { lengthComputable: boolean; loaded: number; total: number }) => void); onload: null | (() => void) } = { onprogress: null, onload: null };
  onload: null | (() => void) = null;
  onerror: null | (() => void) = null;
  onabort: null | (() => void) = null;
  ontimeout: null | (() => void) = null;
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  send(body: unknown) {
    this.body = body;
    FakeXhr.last = this;
  }
  progress(loaded: number, total: number, lengthComputable = true) {
    this.upload.onprogress?.({ lengthComputable, loaded, total });
  }
  respond(status: number, body: unknown) {
    this.upload.onload?.();
    this.status = status;
    this.responseText = typeof body === "string" ? body : JSON.stringify(body);
    this.onload?.();
  }
}

const file = new File(["hello"], "notes.pdf", { type: "application/pdf" });
const location = { pathname: "/admin/documents", search: "?status=failed", assign: vi.fn() };

beforeEach(() => {
  vi.stubGlobal("XMLHttpRequest", FakeXhr);
  vi.stubGlobal("location", location);
  location.assign.mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("api.uploadDocumentWithProgress", () => {
  it("posts the file as multipart form data to /api/documents, like uploadDocument", () => {
    void api.uploadDocumentWithProgress(file, () => undefined);
    const xhr = FakeXhr.last;
    expect(xhr.method).toBe("POST");
    expect(xhr.url).toBe("/api/documents");
    expect(xhr.body).toBeInstanceOf(FormData);
    expect((xhr.body as FormData).get("file")).toBe(file);
    expect([...(xhr.body as FormData).keys()]).toEqual(["file"]);
  });

  it("reports whole percentages of the bytes sent, ignores events without a length, and ends on 100 when the upload is complete", async () => {
    const seen: number[] = [];
    const result = api.uploadDocumentWithProgress(file, (p) => seen.push(p));
    const xhr = FakeXhr.last;
    xhr.progress(0, 400);
    xhr.progress(100, 400);
    xhr.progress(201, 400);
    xhr.progress(5, 0, false); // no total known: nothing to say
    xhr.progress(400, 400);
    xhr.respond(201, { document: doc("d1", "notes.pdf") });
    await result;
    expect(seen).toEqual([0, 25, 50, 100, 100]); // 100 again from the upload's own "load": the bytes are all there
  });

  it("resolves with the stored document", async () => {
    const result = api.uploadDocumentWithProgress(file, () => undefined);
    FakeXhr.last.respond(201, { document: doc("d1", "notes.pdf", { chunkCount: 9 }) });
    expect(await result).toMatchObject({ id: "d1", status: "ready", chunkCount: 9 });
  });

  it("resolves with the failed document on a 422, so its reason can be shown", async () => {
    const result = api.uploadDocumentWithProgress(file, () => undefined);
    FakeXhr.last.respond(422, { document: failedDoc("d2", "notes.pdf", "No selectable text found in this PDF.") });
    expect(await result).toMatchObject({ id: "d2", status: "failed", error: "No selectable text found in this PDF." });
  });

  it("throws the server's own message and status for any other error", async () => {
    const result = api.uploadDocumentWithProgress(file, () => undefined);
    FakeXhr.last.respond(413, { error: "File is too large. The limit is 20 MB.", code: "too_large" });
    const error = await result.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ message: "File is too large. The limit is 20 MB.", status: 413, code: "too_large" });
  });

  it("names the status when the error has no readable body", async () => {
    const result = api.uploadDocumentWithProgress(file, () => undefined);
    FakeXhr.last.respond(502, "<html>Bad gateway</html>");
    await expect(result).rejects.toMatchObject({ message: "Request failed (502)", status: 502 });
  });

  it("says the server could not be reached when the network fails, as request() does", async () => {
    const result = api.uploadDocumentWithProgress(file, () => undefined);
    FakeXhr.last.onerror?.();
    await expect(result).rejects.toThrow("Could not reach the server.");
  });

  it("sends a signed-out person to sign in and back to this page, like request()", async () => {
    const result = api.uploadDocumentWithProgress(file, () => undefined);
    FakeXhr.last.respond(401, { error: "Sign in to continue.", code: "unauthenticated" });
    await expect(result).rejects.toMatchObject({ status: 401 });
    expect(location.assign).toHaveBeenCalledWith(loginUrlFor("/admin/documents?status=failed"));
  });

  it("sends someone on a temporary password to choose a new one, like request()", async () => {
    const result = api.uploadDocumentWithProgress(file, () => undefined);
    FakeXhr.last.respond(403, { error: "Choose a new password first.", code: "password_change_required" });
    await expect(result).rejects.toMatchObject({ status: 403 });
    expect(location.assign).toHaveBeenCalledWith(PASSWORD_CHANGE_PATH);
  });
});
