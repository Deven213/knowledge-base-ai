// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MfaStatusDTO } from "@/lib/types";

const apiMock = vi.hoisted(() => ({
  mfaStatus: vi.fn(),
  mfaSetup: vi.fn(),
  mfaEnable: vi.fn(),
  mfaNewRecoveryCodes: vi.fn(),
  mfaDisable: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api: apiMock }));

import { SecuritySettings } from "@/components/settings/SecuritySettings";

const status = (over: Partial<MfaStatusDTO> = {}): MfaStatusDTO => ({ enabled: false, setupPending: false, available: true, recoveryCodesRemaining: 0, ...over });
const CODES = ["AAAA-BBBB-CCCC", "DDDD-EEEE-FFFF", "GGGG-HHHH-JJJJ"];

beforeEach(() => {
  vi.clearAllMocks();
  apiMock.mfaStatus.mockResolvedValue(status());
});
afterEach(cleanup);

const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("Settings → Security: two-step verification", () => {
  it("offers to turn it on, and says it is off", async () => {
    render(<SecuritySettings />);
    expect(await screen.findByRole("button", { name: /Turn on two-step verification/ })).toBeTruthy();
    expect(screen.getByText("Off")).toBeTruthy();
    expect(screen.getByText(/at least 12 characters/)).toBeTruthy(); // the password advice matches the real rule
  });

  it("says so, and offers nothing, when this server has no key for it", async () => {
    apiMock.mfaStatus.mockResolvedValue(status({ available: false }));
    render(<SecuritySettings />);
    expect(await screen.findByText(/isn't available for this account on this server yet/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Turn on two-step verification/ })).toBeNull();
  });

  it("walks through: password, then the key and a code, then the recovery codes once (Done only after the person confirms they saved them)", async () => {
    apiMock.mfaSetup.mockResolvedValue({ secret: "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", otpauthUri: "otpauth://totp/Knowledge%20Base:me%40acme.test?secret=ABCDEFGHIJKLMNOPQRSTUVWXYZ234567" });
    apiMock.mfaEnable.mockResolvedValue({ enabled: true, recoveryCodes: CODES });
    render(<SecuritySettings />);
    fireEvent.click(await screen.findByRole("button", { name: /Turn on two-step verification/ }));

    const next = screen.getByRole("button", { name: /Continue/ }) as HTMLButtonElement;
    expect(next.disabled).toBe(true); // a password is needed first
    type("Your current password", "my current passphrase");
    fireEvent.click(next);
    await waitFor(() => expect(apiMock.mfaSetup).toHaveBeenCalledWith("my current passphrase"));

    expect((await screen.findByTestId("mfa-secret")).textContent).toBe("ABCD EFGH IJKL MNOP QRST UVWX YZ23 4567");
    expect(screen.queryByLabelText("Your current password")).toBeNull(); // the password is not kept
    expect(screen.getByRole("link", { name: /Open in your authenticator app/ }).getAttribute("href")).toMatch(/^otpauth:\/\/totp\//);

    apiMock.mfaStatus.mockResolvedValue(status({ enabled: true, recoveryCodesRemaining: 3 }));
    type("6-digit code", "123456");
    fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
    await waitFor(() => expect(apiMock.mfaEnable).toHaveBeenCalledWith("123456"));

    const list = await screen.findByTestId("recovery-codes");
    for (const code of CODES) expect(list.textContent).toContain(code);
    expect(screen.getByText(/shown only once/)).toBeTruthy();
    expect(screen.getByText(/Your other devices were signed out/)).toBeTruthy();
    const done = screen.getByRole("button", { name: "Done" }) as HTMLButtonElement;
    expect(done.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/I have saved my recovery codes/));
    expect(done.disabled).toBe(false);
    fireEvent.click(done);

    await waitFor(() => expect(screen.queryByTestId("recovery-codes")).toBeNull()); // gone for good: they are not shown again
    expect(screen.getByText("On")).toBeTruthy();
  });

  it("shows the server's reason when the password or the code is wrong, and stays where it is", async () => {
    apiMock.mfaSetup.mockRejectedValueOnce(new Error("That password isn't right."));
    render(<SecuritySettings />);
    fireEvent.click(await screen.findByRole("button", { name: /Turn on two-step verification/ }));
    type("Your current password", "wrong");
    fireEvent.click(screen.getByRole("button", { name: /Continue/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("That password isn't right.");
    expect(screen.getByLabelText("Your current password")).toBeTruthy();

    apiMock.mfaSetup.mockResolvedValue({ secret: "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", otpauthUri: "otpauth://totp/x" });
    apiMock.mfaEnable.mockRejectedValueOnce(new Error("That code isn't right."));
    type("Your current password", "right");
    fireEvent.click(screen.getByRole("button", { name: /Continue/ }));
    await screen.findByTestId("mfa-secret");
    type("6-digit code", "000000");
    fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
    expect((await screen.findByRole("alert")).textContent).toContain("That code isn't right.");
    expect(screen.queryByTestId("recovery-codes")).toBeNull();
  });

  describe("when it is on", () => {
    beforeEach(() => apiMock.mfaStatus.mockResolvedValue(status({ enabled: true, recoveryCodesRemaining: 2 })));

    it("shows how many recovery codes are left and warns when they run low", async () => {
      render(<SecuritySettings />);
      expect(await screen.findByText("On")).toBeTruthy();
      expect(screen.getByText("2")).toBeTruthy();
      expect(screen.getByText(/Running low/)).toBeTruthy();
    });

    it("turning it off needs the password AND a code, and says what it means", async () => {
      apiMock.mfaDisable.mockResolvedValue({ enabled: false });
      render(<SecuritySettings />);
      fireEvent.click(await screen.findByRole("button", { name: "Turn off" }));
      expect(screen.getByText(/depend on your password alone/)).toBeTruthy();
      const submit = screen.getByRole("button", { name: "Turn off" }) as HTMLButtonElement;
      expect(submit.disabled).toBe(true);
      type("Your current password", "my current passphrase");
      expect(submit.disabled).toBe(true); // still no code
      type(/Code from your app/, "654321");
      expect(submit.disabled).toBe(false);

      apiMock.mfaStatus.mockResolvedValue(status());
      fireEvent.click(submit);
      await waitFor(() => expect(apiMock.mfaDisable).toHaveBeenCalledWith({ currentPassword: "my current passphrase", code: "654321" }));
      expect(await screen.findByText("Two-step verification is off.")).toBeTruthy();
      expect(await screen.findByText("Off")).toBeTruthy();
    });

    it("new recovery codes need the password and a code, then show the new set once and say the old ones are dead", async () => {
      apiMock.mfaNewRecoveryCodes.mockResolvedValue({ recoveryCodes: CODES });
      render(<SecuritySettings />);
      fireEvent.click(await screen.findByRole("button", { name: /New recovery codes/ }));
      expect(screen.getByText(/cancels all the old ones/)).toBeTruthy();
      type("Your current password", "my current passphrase");
      type(/Code from your app/, "654321");
      fireEvent.click(screen.getByRole("button", { name: "Make new codes" }));
      await waitFor(() => expect(apiMock.mfaNewRecoveryCodes).toHaveBeenCalledWith({ currentPassword: "my current passphrase", code: "654321" }));
      expect((await screen.findByTestId("recovery-codes")).textContent).toContain(CODES[0]);
      expect(screen.getByText("Your old recovery codes no longer work.")).toBeTruthy();
    });

    it("Cancel leaves everything as it was and never calls the server", async () => {
      render(<SecuritySettings />);
      fireEvent.click(await screen.findByRole("button", { name: "Turn off" }));
      type("Your current password", "something");
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(screen.queryByLabelText("Your current password")).toBeNull();
      expect(apiMock.mfaDisable).not.toHaveBeenCalled();
      expect(screen.getByText("On")).toBeTruthy();
    });
  });

  it("shows the error instead of a blank page when the status can't be loaded", async () => {
    apiMock.mfaStatus.mockRejectedValue(new Error("Something went wrong."));
    render(<SecuritySettings />);
    expect((await screen.findByRole("alert")).textContent).toContain("Something went wrong.");
  });
});
