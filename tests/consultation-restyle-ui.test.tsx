// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONSENT_VERSION } from "@/lib/consultation-consent";
import { consultationApi as apiMock, detail, LIMITS, noteDto, summary, transcriptDto } from "./consultation-ui-fixtures";
import { installFakeMedia } from "./fake-media";

// How the Doctor consultation screens behave while they wait, when they fail, and how their choices are built: loading is a skeleton that is
// announced, a failure says what happened and offers a way on, and no state is a dead end.

const fakeMedia = installFakeMedia();
const router = vi.hoisted(() => ({ push: vi.fn(), back: vi.fn() }));
vi.mock("@/lib/api", async () => ({ api: (await import("./consultation-ui-fixtures")).consultationApi }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/admin/consultations", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/consultations/RecorderPanel", () => ({ RecorderPanel: () => <div data-testid="recorder" /> }));

import { ConsultationDetail } from "@/components/consultations/ConsultationDetail";
import { ConsultationsPage } from "@/components/consultations/ConsultationsPage";
import { NewConsultationDialog } from "@/components/consultations/NewConsultationDialog";
import { NotADoctor } from "@/components/consultations/NotADoctor";

const ID = "11111111-1111-4111-8111-111111111111";
const never = () => new Promise<never>(() => undefined);

beforeEach(() => {
  vi.clearAllMocks();
  fakeMedia.reset();
});
afterEach(cleanup);
afterAll(fakeMedia.restore);

describe("the consultations list", () => {
  it("shows an announced skeleton while loading, then the rows", async () => {
    apiMock.consultations.mockReturnValue(never());
    const { unmount } = render(<ConsultationsPage />);
    const loading = screen.getByRole("status");
    expect(loading.getAttribute("aria-busy")).toBe("true");
    expect(within(loading).getByText("Loading your consultations…")).toBeTruthy();
    // you can already see the page's one main action, but it waits for the server's rules (limits, consent version) before it can be used
    expect((screen.getByRole("button", { name: /New consultation/ }) as HTMLButtonElement).disabled).toBe(true);
    unmount();

    apiMock.consultations.mockResolvedValue({ consultations: [summary({ patientLabel: "Asha Patel", status: "needs_review" })], limits: LIMITS, consentVersion: CONSENT_VERSION });
    render(<ConsultationsPage />);
    const row = await screen.findByRole("link", { name: /Asha Patel/ });
    expect(row.getAttribute("href")).toBe(`/admin/consultations/${ID}`);
    expect(row.textContent).toContain("Ready for your review"); // the status is written out, not only coloured
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("a failed load says why, keeps the page, and Try again loads it again", async () => {
    apiMock.consultations.mockRejectedValueOnce(new Error("Could not reach the server."));
    render(<ConsultationsPage />);
    expect((await screen.findByRole("alert")).textContent).toContain("Could not reach the server.");
    expect(screen.getByRole("heading", { name: "Consultations" })).toBeTruthy();

    apiMock.consultations.mockResolvedValue({ consultations: [summary({ patientLabel: "Back again" })], limits: LIMITS, consentVersion: CONSENT_VERSION });
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(await screen.findByRole("link", { name: /Back again/ })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(apiMock.consultations).toHaveBeenCalledTimes(2);
  });

  it("an empty list says what to do next and the one main action opens the consent dialog", async () => {
    apiMock.consultations.mockResolvedValue({ consultations: [], limits: LIMITS, consentVersion: CONSENT_VERSION });
    render(<ConsultationsPage />);
    expect(await screen.findByText("No consultations yet")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /New consultation/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /New consultation/ }));
    expect(await screen.findByRole("dialog", { name: "New consultation" })).toBeTruthy();
  });
});

describe("one consultation while it loads or can't be opened", () => {
  it("loading is an announced skeleton", () => {
    apiMock.consultation.mockReturnValue(never());
    render(<ConsultationDetail id={ID} />);
    const loading = screen.getByRole("status");
    expect(loading.getAttribute("aria-busy")).toBe("true");
    expect(within(loading).getByText("Loading the consultation…")).toBeTruthy();
  });

  it("an unreachable consultation keeps a way back and a way to try again", async () => {
    apiMock.consultation.mockRejectedValueOnce(new Error("Could not reach the server."));
    render(<ConsultationDetail id={ID} />);
    expect((await screen.findByRole("alert")).textContent).toContain("Could not reach the server.");
    fireEvent.click(screen.getByRole("button", { name: /Back/ }));
    expect(router.push).toHaveBeenCalledWith("/admin/consultations");

    apiMock.consultation.mockResolvedValue(detail());
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(await screen.findByText(/Consent given by the patient/)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("while the recorder's limits are loading, the ready screen shows a skeleton, not a bare spinner", async () => {
    apiMock.consultations.mockReturnValue(never());
    apiMock.consultation.mockResolvedValue(detail());
    render(<ConsultationDetail id={ID} />);
    await screen.findByText(/Consent given by the patient/);
    const waiting = screen.getByText("Getting ready…");
    expect(waiting.closest("[role=status]")?.getAttribute("aria-busy")).toBe("true");
  });

  it("the transcript has an announced skeleton until its lines arrive", async () => {
    apiMock.consultation.mockResolvedValue(detail({ status: "needs_review", stage: "done", noteVersion: 1 }));
    apiMock.consultationNote.mockResolvedValue(noteDto());
    apiMock.consultationTranscript.mockReturnValue(never());
    render(<ConsultationDetail id={ID} />);
    const transcript = await screen.findByRole("region", { name: "Transcript" });
    // (the player above it has its own status line, so find this one by what it says)
    const loading = within(transcript).getByText("Loading the transcript…").closest("[role=status]");
    expect(loading?.getAttribute("aria-busy")).toBe("true");
  });

  it("every speaker is written out (colour only helps tell the doctor from the rest)", async () => {
    apiMock.consultation.mockResolvedValue(detail({ status: "needs_review", stage: "done", noteVersion: 1 }));
    apiMock.consultationNote.mockResolvedValue(noteDto());
    apiMock.consultationTranscript.mockResolvedValue(transcriptDto());
    render(<ConsultationDetail id={ID} />);
    const transcript = await screen.findByRole("region", { name: "Transcript" });
    await within(transcript).findAllByText("Doctor");
    expect(within(transcript).getAllByText("Patient").length).toBeGreaterThan(0);
  });
});

describe("a person who is not a doctor", () => {
  it("sees the page's title and a plain explanation of how to get the role", () => {
    render(<NotADoctor />);
    expect(screen.getByRole("heading", { name: "Consultations" })).toBeTruthy();
    expect(screen.getByText("Consultations are for doctors")).toBeTruthy();
    expect(screen.getByText(/An administrator can give you that role/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /New consultation/ })).toBeNull(); // nothing to start
  });
});

describe("the consent dialog's choices", () => {
  it("each question is its own labelled group, and every answer is a whole labelled row", () => {
    render(<NewConsultationDialog onClose={vi.fn()} onCreated={vi.fn()} />);
    const dialog = screen.getByRole("dialog", { name: "New consultation" });
    for (const name of ["Language to read the consent in", "Who agreed", "How consent was given"]) {
      expect(within(dialog).getByRole("radiogroup", { name })).toBeTruthy();
    }
    // choosing the label's text chooses the radio (the row is the target, not only the 16 px circle)
    const row = screen.getByText("The patient's parent or legal guardian");
    expect((row.closest("label") as HTMLLabelElement).control).toBe(screen.getByLabelText("The patient's parent or legal guardian"));
    fireEvent.click(row);
    expect((screen.getByLabelText("The patient's parent or legal guardian") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("The patient") as HTMLInputElement).checked).toBe(false);
  });

  it("the consent language switch is a radio group of buttons, one selected", () => {
    render(<NewConsultationDialog onClose={vi.fn()} onCreated={vi.fn()} />);
    const choices = within(screen.getByRole("radiogroup", { name: "Language to read the consent in" })).getAllByRole("radio");
    expect(choices.map((c) => c.getAttribute("aria-checked"))).toEqual(["true", "false", "false"]);
    fireEvent.click(choices[2]!);
    expect(choices.map((c) => c.getAttribute("aria-checked"))).toEqual(["false", "false", "true"]);
  });
});
