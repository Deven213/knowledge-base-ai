// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuditEntryDTO, PlatformMemberDTO, PlatformOrganizationDetailDTO, PlatformOrganizationDTO, SessionDTO } from "@/lib/types";

const apiMock = vi.hoisted(() => ({ me: vi.fn(), platformListOrganizations: vi.fn(), platformGetOrganization: vi.fn(), platformAuditLog: vi.fn() }));
vi.mock("@/lib/api", () => ({ api: apiMock }));

import { PlatformConsole } from "@/components/platform/PlatformConsole";

const session: SessionDTO = {
  user: { id: "me", email: "super@platform.test", displayName: "Super", isPlatformAdmin: true },
  passwordChangeRequired: false,
  passwordUpgradeRecommended: false,
  organization: { id: "hq", name: "Platform HQ", slug: "hq", role: "owner" },
  organizations: [{ id: "hq", name: "Platform HQ", slug: "hq", role: "owner" }],
  permissions: ["members:manage", "platform:admin"],
};
const org = (id: string, name: string, over: Partial<PlatformOrganizationDTO> = {}): PlatformOrganizationDTO => ({
  id,
  name,
  slug: id,
  reference: null,
  status: "active",
  createdAt: "2026-10-01T10:00:00.000Z",
  memberCount: 2,
  ownerCount: 1,
  pendingAdminInvites: 0,
  activation: { status: "activated", loginId: null, expiresAt: null },
  lastLoginAt: null,
  ...over,
});
const member = (id: string, over: Partial<PlatformMemberDTO> = {}): PlatformMemberDTO => ({
  userId: id,
  email: `${id}@acme.test`,
  displayName: null,
  role: "member",
  userStatus: "active",
  lastLoginAt: null,
  joinedAt: "2026-10-02T10:00:00.000Z",
  isPlatformAdmin: false,
  credential: { status: "set", expiresAt: null },
  ...over,
});
const detail = (o: PlatformOrganizationDTO, members: PlatformMemberDTO[]): PlatformOrganizationDetailDTO => ({ organization: o, members, invitations: [], data: { documents: 3, conversations: 5, integrations: 1, consultations: 0 } });

const ORGS = [
  org("acme", "Acme"),
  org("globex", "Globex", { status: "suspended" }),
  org("initech", "Initech", { reference: "CUST-0042", activation: { status: "pending", loginId: "boss@initech.test", expiresAt: "2026-10-14T10:00:00.000Z" } }),
];

/** A phone-sized or a desktop-sized screen: jsdom has no layout, so the media query is answered by hand. */
function stubViewport(wide: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: wide, media: query, addEventListener: () => undefined, removeEventListener: () => undefined, dispatchEvent: () => false }));
}

beforeEach(() => {
  vi.clearAllMocks();
  apiMock.me.mockResolvedValue(session);
  apiMock.platformListOrganizations.mockResolvedValue(ORGS);
  apiMock.platformAuditLog.mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Super Admin console on a wide screen", () => {
  beforeEach(() => stubViewport(true));

  it("lists customers as a table with real column headings, a count and one way in per row", async () => {
    render(<PlatformConsole />);

    const table = await screen.findByRole("table", { name: "Customer workspaces" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Customer", "Status", "People", "Created", "Last sign-in"]);
    expect(within(table).getAllByRole("row")).toHaveLength(4); // the heading and three customers
    expect(within(table).getAllByRole("button", { name: /^Open / })).toHaveLength(3);
    expect(screen.getByText("3 workspaces")).toBeTruthy();
    expect(within(table).getAllByText("No sign-ins yet")).toHaveLength(3); // none of the three has anyone signed in yet
  });

  it("opens a customer from its row as well as from its name", async () => {
    apiMock.platformGetOrganization.mockResolvedValue(detail(ORGS[0]!, [member("pat")]));
    render(<PlatformConsole />);

    const row = (await screen.findByRole("button", { name: "Open Acme" })).closest("tr")!;
    fireEvent.click(within(row).getByText("2")); // anywhere in the row
    expect(await screen.findByText("People (1)")).toBeTruthy();
    expect(apiMock.platformGetOrganization).toHaveBeenCalledTimes(1);
  });

  it("says what to do when there are no customers, and offers a way to retry when the list can't be loaded", async () => {
    apiMock.platformListOrganizations.mockResolvedValueOnce([]);
    const { unmount } = render(<PlatformConsole />);
    expect(await screen.findByText("No customers yet")).toBeTruthy();
    expect(screen.getByText(/Use New customer/)).toBeTruthy();
    unmount();

    apiMock.platformListOrganizations.mockRejectedValueOnce(new Error("Could not reach the server.")).mockResolvedValueOnce(ORGS);
    render(<PlatformConsole />);
    expect((await screen.findByRole("alert")).textContent).toContain("Could not reach the server.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("table", { name: "Customer workspaces" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows a workspace's people as a table and the counts of what it holds", async () => {
    apiMock.platformGetOrganization.mockResolvedValue(
      detail(ORGS[0]!, [member("boss", { role: "owner", lastLoginAt: "2026-10-09T10:00:00.000Z" }), member("pat", { displayName: "Pat Kim", userStatus: "disabled" })]),
    );
    render(<PlatformConsole />);
    fireEvent.click(await screen.findByRole("button", { name: "Open Acme" }));

    const table = await screen.findByRole("table", { name: "People in Acme" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Person", "Role and status", "Activity", "Actions"]);
    const pat = within(within(table).getByText("Pat Kim").closest("tr")!);
    expect(pat.getByText("Disabled")).toBeTruthy();
    expect(pat.getByText("never signed in")).toBeTruthy();
    expect(pat.getByRole("button", { name: "Enable pat@acme.test" })).toBeTruthy();
    // Counts only, from the API: no content.
    for (const [label, value] of [["Documents", "3"], ["Chats", "5"], ["Integrations", "1"]] as const) expect(screen.getByText(label).closest(".card")!.textContent).toBe(label + value);
  });

  it("shows the audit log as a table with a column for the result", async () => {
    const entry = (id: number, over: Partial<AuditEntryDTO> = {}): AuditEntryDTO => ({ id, at: "2026-10-11T10:00:00.000Z", actorEmail: "super@platform.test", action: "platform.organization.suspend", targetOrgId: "acme", targetLabel: "Acme", outcome: "success", ip: "10.0.0.1", details: { method: "POST" }, ...over });
    apiMock.platformAuditLog.mockResolvedValue([entry(2, { action: "platform.access_denied", outcome: "denied", targetLabel: null }), entry(1)]);
    render(<PlatformConsole />);
    fireEvent.click(await screen.findByRole("tab", { name: /Audit log/ }));

    const table = await screen.findByRole("table", { name: "Audit log" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["When", "Action", "By", "Details", "Result"]);
    const [denied, ok] = within(table).getAllByRole("row").slice(1).map((r) => within(r));
    expect(denied!.getByText("Blocked a Super Admin request")).toBeTruthy();
    expect(denied!.getByText("denied")).toBeTruthy();
    expect(ok!.getByText("Success")).toBeTruthy();
    expect(ok!.getByText("10.0.0.1")).toBeTruthy();
    expect(ok!.getByText("method: POST")).toBeTruthy();
  });

  it("marks the current tab the same way as the Settings tabs and keeps it selectable by keyboard roles", async () => {
    render(<PlatformConsole />);
    const customers = await screen.findByRole("tab", { name: /Customers/ });
    expect(customers.getAttribute("aria-selected")).toBe("true");
    expect(customers.className).toMatch(/border-brand-600/);
    expect(screen.getByRole("tablist", { name: "Super Admin sections" }).className).toMatch(/w-max/);
  });
});

describe("Super Admin console on a phone", () => {
  beforeEach(() => stubViewport(false));

  it("lists customers as cards: the whole card opens the customer, with its status words and details inside", async () => {
    apiMock.platformGetOrganization.mockResolvedValue(detail(ORGS[2]!, [member("boss", { role: "owner" })]));
    render(<PlatformConsole />);

    const list = await screen.findByRole("list", { name: "Customer workspaces" });
    expect(screen.queryByRole("table")).toBeNull();
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    const initech = screen.getByRole("button", { name: "Open Initech" });
    expect(within(initech).getByText("Waiting for first sign-in")).toBeTruthy();
    expect(within(initech).getByText("CUST-0042")).toBeTruthy();
    expect(initech.textContent).toContain("login ID boss@initech.test");
    expect(within(screen.getByRole("button", { name: "Open Globex" })).getByText("Suspended")).toBeTruthy();

    fireEvent.click(initech);
    await waitFor(() => expect(apiMock.platformGetOrganization).toHaveBeenCalledWith("initech"));
    expect(await screen.findByRole("list", { name: "People in Initech" })).toBeTruthy();
  });

  it("shows audit entries as cards that say who did what, with the result only when it was not a success", async () => {
    const entry = (id: number, over: Partial<AuditEntryDTO> = {}): AuditEntryDTO => ({ id, at: "2026-10-11T10:00:00.000Z", actorEmail: "owner@acme.test", action: "platform.access_denied", targetOrgId: null, targetLabel: null, outcome: "denied", ip: null, details: {}, ...over });
    apiMock.platformAuditLog.mockResolvedValue([entry(2), entry(1, { action: "org.member.remove", outcome: "success" })]);
    render(<PlatformConsole />);
    fireEvent.click(await screen.findByRole("tab", { name: /Audit log/ }));

    const [denied, ok] = within(await screen.findByRole("list", { name: "Audit log" })).getAllByRole("listitem");
    expect(within(denied!).getByText("denied")).toBeTruthy();
    expect(within(denied!).getByText(/by owner@acme.test/)).toBeTruthy();
    expect(within(ok!).queryByText("denied")).toBeNull();
    expect(within(ok!).getByText("Removed a person")).toBeTruthy();
  });
});
