// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IntegrationDTO } from "@/lib/integrations";

const apiMock = vi.hoisted(() => ({ syncIntegration: vi.fn(), disconnectIntegration: vi.fn(), updateIntegration: vi.fn(), integrationFolders: vi.fn() }));
vi.mock("@/lib/api", () => ({ api: apiMock }));

import { CloudDriveSettings } from "@/components/integrations/CloudDriveSettings";

const drive = (over: Partial<IntegrationDTO> = {}): IntegrationDTO => ({
  id: "int-drive",
  type: "google_drive",
  name: "Google Drive",
  enabled: true,
  status: "connected",
  configuration: { folderId: "f1", folderName: "My Drive / Policies" },
  accountLabel: "ann@acme.test",
  lastError: null,
  lastSyncAt: null,
  lastRun: null,
  oauth: { configured: true, missingConfig: [], redirectUri: "http://localhost:3000/api/integrations/google-drive/callback" },
  connected: true,
  ...over,
});

const onChange = vi.fn();
const notify = vi.fn();
let nativeConfirm: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  // Some embedded browsers never show a native dialog and confirm() just returns false: Disconnect must not depend on it.
  nativeConfirm = vi.fn(() => false);
  vi.stubGlobal("confirm", nativeConfirm);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const renderDrive = (integration = drive()) => render(<CloudDriveSettings integration={integration} onChange={onChange} notify={notify} />);

describe("Google Drive / OneDrive settings", () => {
  it("shows a connected account, its folder and the file types, with Sync Now and Disconnect", () => {
    renderDrive();
    expect(screen.getByText("Connected")).toBeTruthy();
    expect(screen.getByText("Google Drive account: ann@acme.test")).toBeTruthy();
    expect(screen.getByRole("button", { name: /My Drive \/ Policies/ })).toBeTruthy();
    for (const type of ["PDF", "DOCX", "TXT", "MD"]) expect(screen.getByText(type)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Sync Now/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Disconnect/ })).toBeTruthy();
  });

  it("offers to connect, and says where it goes, when nothing is connected", () => {
    renderDrive(drive({ connected: false, status: "not_connected", accountLabel: null, configuration: {} }));
    expect(screen.getByText("Not connected")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Connect Google Drive/ }).getAttribute("href")).toBe("/api/integrations/google-drive/connect");
    expect(screen.getByText(/sent to Google to sign in/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Disconnect/ })).toBeNull();
  });

  it("says exactly what the server is missing, and offers no connection, when it is not configured", () => {
    renderDrive(drive({ connected: false, oauth: { configured: false, missingConfig: ["GOOGLE_OAUTH_CLIENT_ID", "INTEGRATIONS_ENCRYPTION_KEY"], redirectUri: "http://localhost:3000/cb" } }));
    expect(screen.getByText(/Google Drive is not configured/)).toBeTruthy();
    expect(screen.getByText("GOOGLE_OAUTH_CLIENT_ID")).toBeTruthy();
    expect(screen.getByText("INTEGRATIONS_ENCRYPTION_KEY")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Connect/ })).toBeNull();
  });

  describe("Disconnect", () => {
    const openDisconnect = () => {
      fireEvent.click(screen.getByRole("button", { name: /Disconnect/ }));
      return screen.getByRole("dialog");
    };

    it("asks in the page, says what is kept, and does nothing until confirmed (never the browser's own dialog)", () => {
      renderDrive();
      const dialog = openDisconnect();

      expect(within(dialog).getByText("Disconnect Google Drive?")).toBeTruthy();
      expect(dialog.textContent).toMatch(/Syncing stops and the stored connection to Google Drive is removed/);
      expect(dialog.textContent).toMatch(/imported, the selected folder and the sync history are kept/);
      expect(apiMock.disconnectIntegration).not.toHaveBeenCalled();
      expect(nativeConfirm).not.toHaveBeenCalled();
    });

    it("Cancel and Escape leave the connection alone", () => {
      renderDrive();
      openDisconnect();
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
      expect(screen.queryByRole("dialog")).toBeNull();

      openDisconnect();
      fireEvent.keyDown(window, { key: "Escape" });
      expect(screen.queryByRole("dialog")).toBeNull();

      expect(apiMock.disconnectIntegration).not.toHaveBeenCalled();
      expect(onChange).not.toHaveBeenCalled();
    });

    it("disconnects on confirmation, closes the dialog, hands the updated integration up and says so", async () => {
      const after = drive({ connected: false, status: "not_connected", accountLabel: null });
      apiMock.disconnectIntegration.mockResolvedValue(after);
      renderDrive();
      const dialog = openDisconnect();

      fireEvent.click(within(dialog).getByRole("button", { name: "Disconnect" }));

      await waitFor(() => expect(apiMock.disconnectIntegration).toHaveBeenCalledWith("int-drive"));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(onChange).toHaveBeenCalledWith(after);
      expect(notify).toHaveBeenCalledWith("Google Drive disconnected.");
      expect(nativeConfirm).not.toHaveBeenCalled();
    });

    it("shows the server's reason inside the dialog and stays connected when it refuses", async () => {
      apiMock.disconnectIntegration.mockRejectedValue(new Error("Could not reach Google to revoke the access."));
      renderDrive();
      const dialog = openDisconnect();

      fireEvent.click(within(dialog).getByRole("button", { name: "Disconnect" }));

      expect((await within(dialog).findByRole("alert")).textContent).toContain("Could not reach Google");
      expect(screen.getByRole("dialog")).toBeTruthy();
      expect(onChange).not.toHaveBeenCalled();
      expect(notify).not.toHaveBeenCalled();
    });

    it("is not offered while a sync is running", () => {
      renderDrive(drive({ status: "syncing" }));
      expect((screen.getByRole("button", { name: /Disconnect/ }) as HTMLButtonElement).disabled).toBe(true);
    });

    it("uses the right names for OneDrive", () => {
      renderDrive(drive({ type: "onedrive", name: "OneDrive", accountLabel: "ann@acme.test" }));
      expect(screen.getByText("Microsoft account: ann@acme.test")).toBeTruthy();
      expect(openDisconnect().textContent).toMatch(/Disconnect OneDrive\?/);
    });
  });
});
