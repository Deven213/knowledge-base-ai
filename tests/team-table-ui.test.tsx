// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InvitationDTO, MemberDTO, OrgRole, SessionDTO } from "@/lib/types";

const apiMock = vi.hoisted(() => ({
  me: vi.fn(),
  listMembers: vi.fn(),
  listInvitations: vi.fn(),
  changeMemberRole: vi.fn(),
  removeMember: vi.fn(),
  createInvitation: vi.fn(),
  revokeInvitation: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api: apiMock }));

import { TeamManagement } from "@/components/settings/TeamManagement";
import { formatDate } from "@/components/ui";

const ALL = ["chat", "documents:read", "documents:write", "documents:delete", "integrations:manage", "members:manage"];
const session = (role: OrgRole): SessionDTO => ({
  user: { id: "me", email: "me@acme.test", displayName: "Me", isPlatformAdmin: false },
  passwordChangeRequired: false,
  passwordUpgradeRecommended: false,
  organization: { id: "o1", name: "Acme", slug: "acme", role },
  organizations: [{ id: "o1", name: "Acme", slug: "acme", role }],
  permissions: ALL,
});
const member = (id: string, role: OrgRole, over: Partial<MemberDTO> = {}): MemberDTO => ({ userId: id, email: `${id}@acme.test`, displayName: null, role, status: "active", joinedAt: "2026-10-01T10:00:00.000Z", ...over });
const invitation = (id: string, status: InvitationDTO["status"], over: Partial<InvitationDTO> = {}): InvitationDTO => ({
  id,
  email: `${id}@guest.test`,
  role: "viewer",
  status,
  expiresAt: "2026-10-20T00:00:00.000Z",
  createdAt: "2026-10-13T00:00:00.000Z",
  invitedBy: "me@acme.test",
  ...over,
});

// Dates are written in the viewer's own locale, so the expectations are built the same way.
const JOINED = formatDate("2026-10-01T10:00:00.000Z");
const EXPIRES = formatDate("2026-10-20T00:00:00.000Z");

type Scope = ReturnType<typeof within>;

const PEOPLE = [member("me", "admin"), member("boss", "owner"), member("pat", "member", { displayName: "Pat Kim" }), member("vic", "viewer", { status: "disabled" })];

/** A phone-sized or a desktop-sized screen: jsdom has no layout, so the media query is answered by hand. */
function stubViewport(wide: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: wide, media: query, addEventListener: () => undefined, removeEventListener: () => undefined, dispatchEvent: () => false }));
}

let nativeConfirm: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.clearAllMocks();
  apiMock.me.mockResolvedValue(session("admin"));
  apiMock.listMembers.mockResolvedValue(PEOPLE);
  apiMock.listInvitations.mockResolvedValue([]);
  // Some embedded browsers never show a native dialog and confirm() just returns false. Nothing on this page may depend on it.
  nativeConfirm = vi.fn(() => false);
  vi.stubGlobal("confirm", nativeConfirm);
  stubViewport(true);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Team: people on a wide screen", () => {
  it("is a table built from the API's members: who, role, joined, and what you may do to each", async () => {
    render(<TeamManagement />);

    const table = await screen.findByRole("table", { name: "Members of Acme" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Person", "Role", "Joined", "Actions"]);
    const rows = within(table).getAllByRole("row").slice(1); // the first row is the heading
    expect(rows).toHaveLength(4);

    const [me, boss, pat, vic] = rows.map((r) => within(r)) as [Scope, Scope, Scope, Scope];
    expect(me.getByText("me@acme.test")).toBeTruthy();
    expect(me.getByText("You")).toBeTruthy();
    expect(me.getByText("Administrator")).toBeTruthy(); // can't change their own role: a badge, not a menu
    expect(boss.getByText("Owner")).toBeTruthy();
    expect(boss.queryByRole("button")).toBeNull(); // an administrator can't remove an owner
    expect(pat.getByText("Pat Kim")).toBeTruthy(); // the name, with the email under it
    expect(pat.getByText("pat@acme.test")).toBeTruthy();
    expect(pat.getByText(JOINED)).toBeTruthy();
    expect(pat.getByRole("combobox", { name: "Role of pat@acme.test" })).toBeTruthy();
    expect(pat.getByRole("button", { name: "Remove pat@acme.test" })).toBeTruthy();
    expect(vic.getByText("Disabled")).toBeTruthy(); // status is a word, not only a colour
    expect(screen.getByText("4 members. Documents are shared with everyone here; chats stay private to their author.")).toBeTruthy();
  });

  it("lists invitations with a clear status each, and only a pending one can be revoked", async () => {
    apiMock.listInvitations.mockResolvedValue([invitation("new", "pending"), invitation("joined", "accepted"), invitation("old", "revoked"), invitation("late", "expired")]);
    render(<TeamManagement />);

    const table = await screen.findByRole("table", { name: "Invitations" });
    const row = (email: string) => within(within(table).getByText(email).closest("tr")!);
    expect(row("new@guest.test").getByText("Pending")).toBeTruthy();
    expect(row("new@guest.test").getByText(`expires ${EXPIRES}`)).toBeTruthy();
    expect(row("joined@guest.test").getByText("Accepted")).toBeTruthy();
    expect(row("old@guest.test").getByText("Revoked")).toBeTruthy();
    expect(row("late@guest.test").getByText("Expired")).toBeTruthy();
    expect(within(table).getAllByRole("button", { name: /Revoke the invitation for/ })).toHaveLength(1);

    apiMock.revokeInvitation.mockResolvedValue(undefined);
    apiMock.listInvitations.mockResolvedValue([invitation("new", "revoked")]);
    fireEvent.click(screen.getByRole("button", { name: "Revoke the invitation for new@guest.test" }));
    await waitFor(() => expect(apiMock.revokeInvitation).toHaveBeenCalledWith("new"));
    await waitFor(() => expect(screen.queryByRole("button", { name: /Revoke the invitation for/ })).toBeNull());
  });

  it("says what to do next when there are no invitations", async () => {
    render(<TeamManagement />);
    expect(await screen.findByText("No invitations yet")).toBeTruthy();
    expect(screen.queryByRole("table", { name: "Invitations" })).toBeNull();
  });

  it("copies a fresh invitation link with one click", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    apiMock.createInvitation.mockResolvedValue({ invitation: invitation("new", "pending"), url: "http://localhost:3000/invite?token=abc" });
    render(<TeamManagement />);

    fireEvent.change(await screen.findByLabelText("Email address"), { target: { value: "new@guest.test" } });
    fireEvent.click(screen.getByRole("button", { name: /Create invitation/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Copy link/ }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith("http://localhost:3000/invite?token=abc"));
    expect(await screen.findByRole("button", { name: /Copied/ })).toBeTruthy();
  });

  it("explains what a role is allowed to do under the role field", async () => {
    render(<TeamManagement />);
    const role = (await screen.findByLabelText("Role")) as HTMLSelectElement;
    expect(role.getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getByText("Uploads documents and chats.")).toBeTruthy();
    fireEvent.change(role, { target: { value: "viewer" } });
    expect(screen.getByText("Chats and reads documents.")).toBeTruthy();
  });
});

describe("Team: people on a phone", () => {
  beforeEach(() => {
    stubViewport(false);
    apiMock.listInvitations.mockResolvedValue([invitation("new", "pending"), invitation("joined", "accepted")]);
  });

  it("is a list of cards, each with the person, their role control, when they joined and Remove, and no table", async () => {
    render(<TeamManagement />);

    const list = await screen.findByRole("list", { name: "Members of Acme" });
    expect(screen.queryByRole("table")).toBeNull();
    const cards = within(list).getAllByRole("listitem");
    expect(cards).toHaveLength(4);

    const pat = within(cards[2]!);
    expect(pat.getByText("Pat Kim")).toBeTruthy();
    expect(pat.getByText(`Joined ${JOINED}`)).toBeTruthy();
    expect(pat.getByRole("combobox", { name: "Role of pat@acme.test" })).toBeTruthy();
    expect(pat.getByRole("button", { name: "Remove pat@acme.test" }).textContent).toContain("Remove"); // a word on a phone, not just an icon
    expect(within(cards[1]!).queryByRole("button")).toBeNull(); // the owner can't be removed by an administrator
    expect(within(cards[3]!).getByText("Disabled")).toBeTruthy();
  });

  it("shows invitations as cards with their status, and Revoke for a pending one", async () => {
    render(<TeamManagement />);

    const list = await screen.findByRole("list", { name: "Invitations" });
    const [pending, accepted] = within(list).getAllByRole("listitem");
    expect(within(pending!).getByText("Pending")).toBeTruthy();
    expect(within(pending!).getByText(`Expires ${EXPIRES}`)).toBeTruthy();
    expect(within(pending!).getByRole("button", { name: "Revoke the invitation for new@guest.test" })).toBeTruthy();
    expect(within(accepted!).getByText("Accepted")).toBeTruthy();
    expect(within(accepted!).queryByRole("button")).toBeNull();
  });

  it("removes a person through the same confirmation", async () => {
    apiMock.removeMember.mockResolvedValue(PEOPLE.filter((m) => m.userId !== "pat"));
    render(<TeamManagement />);

    fireEvent.click(await screen.findByRole("button", { name: "Remove pat@acme.test" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remove from workspace" }));

    await waitFor(() => expect(apiMock.removeMember).toHaveBeenCalledWith("pat"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(within(screen.getByRole("list", { name: "Members of Acme" })).getAllByRole("listitem")).toHaveLength(3);
    expect(nativeConfirm).not.toHaveBeenCalled();
  });
});

describe("Team: removing someone", () => {
  const openRemove = async (email = "pat@acme.test") => {
    fireEvent.click(await screen.findByRole("button", { name: `Remove ${email}` }));
    return screen.getByRole("dialog");
  };

  it("asks in the page, names who is removed and that access is lost at once, and does nothing until confirmed", async () => {
    render(<TeamManagement />);
    const dialog = await openRemove();

    expect(within(dialog).getByText("Remove pat@acme.test?")).toBeTruthy();
    expect(dialog.textContent).toMatch(/pat@acme\.test loses access to Acme immediately and is signed out of it/);
    expect(dialog.textContent).toMatch(/account is not deleted, and you can invite them again later/);
    expect(apiMock.removeMember).not.toHaveBeenCalled();
    expect(nativeConfirm).not.toHaveBeenCalled(); // the browser's own dialog is never used
  });

  it("Cancel and Escape remove nobody", async () => {
    render(<TeamManagement />);
    await openRemove();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    await openRemove();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();

    expect(apiMock.removeMember).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Remove pat@acme.test" })).toBeTruthy();
  });

  it("removes the person on confirmation, closes the dialog and updates the table from the server's answer", async () => {
    apiMock.removeMember.mockResolvedValue(PEOPLE.filter((m) => m.userId !== "pat"));
    render(<TeamManagement />);
    const dialog = await openRemove();

    fireEvent.click(within(dialog).getByRole("button", { name: "Remove from workspace" }));

    await waitFor(() => expect(apiMock.removeMember).toHaveBeenCalledWith("pat"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByRole("button", { name: "Remove pat@acme.test" })).toBeNull();
    expect(screen.getByText("3 members. Documents are shared with everyone here; chats stay private to their author.")).toBeTruthy();
    expect(nativeConfirm).not.toHaveBeenCalled();
  });

  it("shows the server's reason inside the dialog when it refuses, keeps the person listed, and can be retried", async () => {
    apiMock.removeMember.mockRejectedValueOnce(new Error("A workspace always needs an owner.")).mockResolvedValueOnce(PEOPLE.filter((m) => m.userId !== "pat"));
    render(<TeamManagement />);
    const dialog = await openRemove();

    fireEvent.click(within(dialog).getByRole("button", { name: "Remove from workspace" }));

    expect((await within(dialog).findByRole("alert")).textContent).toContain("A workspace always needs an owner.");
    expect(screen.getByRole("dialog")).toBeTruthy(); // still open
    expect(within(screen.getByRole("table", { name: "Members of Acme" })).getByText("Pat Kim")).toBeTruthy();

    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remove from workspace" }));
    await waitFor(() => expect(apiMock.removeMember).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("Team: states", () => {
  it("shows the error, not a spinner for ever, when the first request fails", async () => {
    apiMock.me.mockRejectedValue(new Error("Could not reach the server."));
    render(<TeamManagement />);
    expect((await screen.findByRole("alert")).textContent).toContain("Could not reach the server.");
  });

  it("tells a member why there is nothing to manage, with their role and the workspace", async () => {
    apiMock.me.mockResolvedValue({ ...session("member"), permissions: ["chat"] });
    render(<TeamManagement />);
    expect(await screen.findByText("Only administrators manage the team")).toBeTruthy();
    expect(screen.getByText(/Your role in/).textContent).toContain("is member");
    expect(apiMock.listMembers).not.toHaveBeenCalled();
  });
});
