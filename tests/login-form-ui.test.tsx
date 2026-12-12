// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LoginForm } from "@/components/auth/LoginForm";

const respond = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

async function submit(fetchMock: ReturnType<typeof respond>) {
  vi.stubGlobal("fetch", fetchMock);
  render(<LoginForm redirect="/admin" emailPlaceholder="you@company.com" />);
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "boss@initech.test" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "some password" } });
  fireEvent.click(screen.getByRole("button", { name: /Sign In/ }));
  return screen.findByRole("alert");
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("sign-in errors", () => {
  it("tells people their workspace is suspended instead of a vague 'unavailable' message", async () => {
    const alert = await submit(respond(403, { error: "Your workspace is suspended. Please contact your administrator.", code: "workspace_suspended" }));
    expect(alert.textContent).toContain("Your workspace is suspended");
    expect((screen.getByLabelText("Password") as HTMLInputElement).value).toBe(""); // the password is cleared
  });

  it("keeps the generic messages for wrong details and for too many attempts", async () => {
    expect((await submit(respond(401, { error: "Invalid email or password." }))).textContent).toContain("Invalid email or password.");
    cleanup();
    expect((await submit(respond(429, { error: "Too many sign-in attempts. Please wait a few minutes and try again." }))).textContent).toContain("Too many sign-in attempts");
  });

  it("says sign-in is unavailable for a server failure", async () => {
    expect((await submit(respond(500, { error: "Something went wrong." }))).textContent).toContain("Sign-in is unavailable right now");
  });
});

describe("first-time sign-in", () => {
  it("shows the server's explanation when a temporary password has expired", async () => {
    const alert = await submit(respond(403, { error: "Your temporary password has expired. Ask your administrator for new credentials.", code: "temporary_password_expired" }));
    expect(alert.textContent).toContain("temporary password has expired");
  });

  it("the login page tells first-time customers to use their temporary password, and has no separate activation flow", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const source = fs.readFileSync(path.join(process.cwd(), "src/app/login/page.tsx"), "utf8");
    expect(source).toContain("Sign in with the temporary password you were given");
    expect(source).toContain("choose your own password");
    expect(source).not.toMatch(/\/activate|Activate account|verification code/i);
    expect(fs.existsSync(path.join(process.cwd(), "src/app/activate"))).toBe(false);
    expect(fs.existsSync(path.join(process.cwd(), "src/app/api/auth/activation"))).toBe(false);
  });

  it("the password page is a protected page (a session is needed), and the product stays protected", async () => {
    const { isProtectedApi, isProtectedPage, PASSWORD_CHANGE_PATH } = await import("@/lib/auth-routes");
    expect(PASSWORD_CHANGE_PATH).toBe("/change-password");
    expect(isProtectedPage("/change-password")).toBe(true);
    expect(isProtectedPage("/admin")).toBe(true);
    expect(isProtectedPage("/platform")).toBe(true);
    expect(isProtectedApi("/api/platform/organizations")).toBe(true);
    expect(isProtectedApi("/api/org/members")).toBe(true);
  });
});

describe("two-step verification at sign-in", () => {
  /** Answers the password step with a challenge, then each code attempt with the next queued answer. */
  function server(codeAnswers: { status: number; body: unknown }[]) {
    const queue = [...codeAnswers];
    return vi.fn(async (url: string) => {
      if (url === "/api/auth/login") return new Response(JSON.stringify({ mfaRequired: true, challenge: "challenge-token", expiresAt: "2999-01-01T00:00:00.000Z" }), { status: 200, headers: { "content-type": "application/json" } });
      const next = queue.shift() ?? { status: 500, body: {} };
      return new Response(JSON.stringify(next.body), { status: next.status, headers: { "content-type": "application/json" } });
    });
  }

  async function passwordStep(fetchMock: ReturnType<typeof server>) {
    vi.stubGlobal("fetch", fetchMock);
    render(<LoginForm redirect="/admin/documents" emailPlaceholder="you@company.com" />);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "boss@initech.test" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "some password" } });
    fireEvent.click(screen.getByRole("button", { name: /Sign In/ }));
    return screen.findByLabelText("Verification code");
  }
  const lastBody = (fetchMock: ReturnType<typeof server>, index: number) => JSON.parse(((fetchMock.mock.calls[index] as unknown as [string, RequestInit])[1].body as string) ?? "{}");

  it("asks for the code after the password is accepted, forgets the password, and signs in with the right code", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { assign });
    const fetchMock = server([{ status: 200, body: { redirect: "/admin/documents" } }]);
    const input = await passwordStep(fetchMock);

    expect(screen.queryByLabelText("Password")).toBeNull(); // the password is no longer held
    expect(screen.getByText(/6-digit code from your authenticator app/)).toBeTruthy();
    expect(assign).not.toHaveBeenCalled(); // no session yet: the password alone signs nobody in

    const submit = screen.getByRole("button", { name: /Verify and sign in/ }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true); // nothing typed
    fireEvent.change(input, { target: { value: "123 456" } });
    expect(submit.disabled).toBe(false);
    fireEvent.click(submit);

    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith("/admin/documents"));
    expect(fetchMock.mock.calls[1]![0]).toBe("/api/auth/mfa/verify");
    expect(lastBody(fetchMock, 1)).toEqual({ challenge: "challenge-token", code: "123 456" });
  });

  it("shows the server's message for a wrong code, clears the box, and lets them try again on the same sign-in", async () => {
    vi.stubGlobal("location", { assign: vi.fn() });
    const fetchMock = server([{ status: 401, body: { error: "That code isn't right.", code: "mfa_invalid_code" } }]);
    const input = (await passwordStep(fetchMock)) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "000000" } });
    fireEvent.click(screen.getByRole("button", { name: /Verify and sign in/ }));

    expect((await screen.findByRole("alert")).textContent).toContain("That code isn't right.");
    expect((screen.getByLabelText("Verification code") as HTMLInputElement).value).toBe("");
  });

  it("goes back to the password screen, with the reason, when the sign-in expired or ran out of attempts", async () => {
    vi.stubGlobal("location", { assign: vi.fn() });
    const fetchMock = server([{ status: 401, body: { error: "This sign-in expired. Enter your email and password again.", code: "mfa_challenge_expired" } }]);
    const input = await passwordStep(fetchMock);
    fireEvent.change(input, { target: { value: "000000" } });
    fireEvent.click(screen.getByRole("button", { name: /Verify and sign in/ }));

    expect((await screen.findByRole("alert")).textContent).toContain("expired");
    expect(screen.getByLabelText("Password")).toBeTruthy();
    expect((screen.getByLabelText("Password") as HTMLInputElement).value).toBe(""); // typed again
    expect(screen.queryByLabelText("Verification code")).toBeNull();
  });

  it("shows the rate-limit and the 'not set up on this server' messages, but a server failure stays generic", async () => {
    vi.stubGlobal("location", { assign: vi.fn() });
    const fetchMock = server([
      { status: 429, body: { error: "Too many wrong codes. Please wait a few minutes and try again." } },
      { status: 503, body: { error: "Two-step verification isn't available on this server right now. Ask your administrator." } },
      { status: 500, body: { error: "stack trace with /srv/app/secret.ts" } },
    ]);
    const input = await passwordStep(fetchMock);
    const submit = () => fireEvent.click(screen.getByRole("button", { name: /Verify and sign in/ }));
    fireEvent.change(input, { target: { value: "111111" } });
    submit();
    expect((await screen.findByRole("alert")).textContent).toContain("Too many wrong codes");
    fireEvent.change(screen.getByLabelText("Verification code"), { target: { value: "111111" } });
    submit();
    await vi.waitFor(() => expect(screen.getByRole("alert").textContent).toContain("isn't available on this server"));
    fireEvent.change(screen.getByLabelText("Verification code"), { target: { value: "111111" } });
    submit();
    await vi.waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Sign-in is unavailable right now"));
    expect(screen.getByRole("alert").textContent).not.toContain("secret.ts");
  });

  it("offers recovery codes for a lost phone, and 'Start over' returns to the password screen", async () => {
    vi.stubGlobal("location", { assign: vi.fn() });
    const fetchMock = server([{ status: 200, body: { redirect: "/settings/security" } }]);
    await passwordStep(fetchMock);

    fireEvent.click(screen.getByRole("button", { name: /Lost your phone/ }));
    const box = screen.getByLabelText("Recovery code") as HTMLInputElement;
    expect(screen.getByText(/Each one works only once/)).toBeTruthy();
    fireEvent.change(box, { target: { value: "ABCD-EFGH-JKMN" } });
    fireEvent.click(screen.getByRole("button", { name: /Use my authenticator app/ }));
    expect((screen.getByLabelText("Verification code") as HTMLInputElement).value).toBe(""); // switching clears what was typed

    fireEvent.click(screen.getByRole("button", { name: "Start over" }));
    expect(screen.getByLabelText("Password")).toBeTruthy();
    expect(screen.queryByLabelText("Verification code")).toBeNull();
  });

  it("a normal account (no two-step verification) signs in exactly as before, with no code screen", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { assign });
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ redirect: "/admin" }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    render(<LoginForm redirect="/admin" emailPlaceholder="you@company.com" />);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "boss@initech.test" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "some password" } });
    fireEvent.click(screen.getByRole("button", { name: /Sign In/ }));
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith("/admin"));
    expect(screen.queryByLabelText("Verification code")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
