// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LoginForm } from "@/components/auth/LoginForm";

const DEMO = { email: "demo@example.test", password: "Shown-Demo-Pass-42" };

let written: string[];
beforeEach(() => {
  written = [];
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: vi.fn(async (text: string) => void written.push(text)) } });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Try Demo Account on the sign-in page", () => {
  it("renders nothing about a demo account unless the server handed it one", () => {
    render(<LoginForm redirect="/admin" emailPlaceholder="you@company.com" />);
    expect(screen.queryByText("Try Demo Account")).toBeNull();
    expect(screen.queryByRole("button", { name: /Fill Demo Credentials/ })).toBeNull();
    expect(document.querySelector('form[action="/api/auth/demo"]')).toBeNull();
  });

  it("shows the demo email and password, each with a Copy button, below the sign-in form", () => {
    render(<LoginForm redirect="/admin" emailPlaceholder="you@company.com" demo={DEMO} />);
    expect(screen.getByRole("heading", { name: "Try Demo Account" })).toBeTruthy();
    expect(screen.getByText("Demo Email / User ID")).toBeTruthy();
    expect(screen.getByText("Demo Password")).toBeTruthy();
    expect(screen.getByText(DEMO.email)).toBeTruthy();
    expect(screen.getByText(DEMO.password)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy demo email" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy demo password" })).toBeTruthy();
    // the panel comes after the sign-in form in the page
    const form = screen.getByRole("button", { name: "Sign In" });
    const panel = screen.getByRole("heading", { name: "Try Demo Account" });
    expect(form.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("copies exactly the value next to each Copy button, and says so", async () => {
    render(<LoginForm redirect="/admin" emailPlaceholder="you@company.com" demo={DEMO} />);
    fireEvent.click(screen.getByRole("button", { name: "Copy demo email" }));
    await waitFor(() => expect(written).toEqual([DEMO.email]));
    await waitFor(() => expect(screen.getAllByText("Copied").length).toBe(1));
    fireEvent.click(screen.getByRole("button", { name: "Copy demo password" }));
    await waitFor(() => expect(written).toEqual([DEMO.email, DEMO.password]));
  });

  it("falls back to the older copy command where the Clipboard API is missing", async () => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
    const exec = vi.fn(() => true);
    Object.defineProperty(document, "execCommand", { configurable: true, value: exec });
    render(<LoginForm redirect="/admin" emailPlaceholder="you@company.com" demo={DEMO} />);
    fireEvent.click(screen.getByRole("button", { name: "Copy demo password" }));
    await waitFor(() => expect(exec).toHaveBeenCalledWith("copy"));
    await waitFor(() => expect(screen.getAllByText("Copied").length).toBe(1));
  });

  it("Fill Demo Credentials fills the form, which then signs in with those details through the normal sign-in", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ redirect: "/admin" }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    // jsdom has no navigation; the form navigates with window.location.assign after a successful sign-in
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });

    render(<LoginForm redirect="/admin" emailPlaceholder="you@company.com" demo={DEMO} />);
    const signIn = screen.getByRole("button", { name: "Sign In" }) as HTMLButtonElement;
    expect(signIn.disabled).toBe(true); // empty form

    fireEvent.click(screen.getByRole("button", { name: "Fill Demo Credentials" }));
    expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe(DEMO.email);
    expect((screen.getByLabelText("Password") as HTMLInputElement).value).toBe(DEMO.password);
    expect((screen.getByLabelText("Password") as HTMLInputElement).type).toBe("password"); // still masked
    expect(screen.getByText(/Filled in above/)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled(); // filling does not sign in by itself

    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/auth/login");
    expect(JSON.parse(init.body as string)).toEqual({ email: DEMO.email, password: DEMO.password, redirect: "/admin" });
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/admin"));
  });

  it("fills over what was typed, and clears an earlier error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Invalid email or password." }), { status: 401, headers: { "content-type": "application/json" } })));
    render(<LoginForm redirect="/admin" emailPlaceholder="you@company.com" demo={DEMO} />);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "someone@else.test" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "wrong wrong" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    await screen.findByRole("alert");

    fireEvent.click(screen.getByRole("button", { name: "Fill Demo Credentials" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe(DEMO.email);
  });

  it("keeps the older one-step button, posting only where to go afterwards (never the password)", () => {
    render(<LoginForm redirect="/chat" emailPlaceholder="you@company.com" demo={DEMO} />);
    const form = document.querySelector('form[action="/api/auth/demo"]') as HTMLFormElement;
    expect(form.method).toBe("post");
    expect([...new FormData(form).keys()]).toEqual(["redirect"]);
    expect(new FormData(form).get("redirect")).toBe("/chat");
  });

  it("is not shown on the two-step verification screen", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ mfaRequired: true, challenge: "c", expiresAt: "2030-01-01T00:00:00Z" }), { status: 200, headers: { "content-type": "application/json" } })));
    render(<LoginForm redirect="/admin" emailPlaceholder="you@company.com" demo={DEMO} />);
    fireEvent.click(screen.getByRole("button", { name: "Fill Demo Credentials" }));
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    await screen.findByLabelText("Verification code");
    expect(screen.queryByText("Try Demo Account")).toBeNull();
  });
});
