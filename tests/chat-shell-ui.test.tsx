// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatSidebar } from "@/components/chat/ChatSidebar";
import { PendingAssistantBubble } from "@/components/chat/MessageBubble";
import { SLOW_ANSWER_SECONDS } from "@/components/chat/answer/ResponseStatus";
import type { ConversationSummaryDTO } from "@/lib/types";

afterEach(cleanup);

const now = new Date();
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString();
const chat = (id: string, title: string, updatedAt: string): ConversationSummaryDTO => ({ id, title, updatedAt, createdAt: updatedAt, knowledgeScope: null }) as ConversationSummaryDTO;

describe("ChatSidebar", () => {
  const conversations = [chat("a", "Rosacea prevalence", now.toISOString()), chat("b", "Metformin side effects", daysAgo(1)), chat("c", "Older question", daysAgo(5))];

  function setup(overrides: Partial<React.ComponentProps<typeof ChatSidebar>> = {}) {
    const props = { conversations, activeId: "a", search: "", onSearch: vi.fn(), onSelect: vi.fn(), onNew: vi.fn(), onDelete: vi.fn(), ...overrides };
    render(<ChatSidebar {...props} />);
    return props;
  }

  it("groups chats by day under headings, newest first", () => {
    setup();
    const today = screen.getByRole("region", { name: "Today" });
    expect(within(today).getByText("Rosacea prevalence")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Yesterday" })).getByText("Metformin side effects")).toBeTruthy();
    expect(screen.getByText("Older question")).toBeTruthy();
  });

  it("marks the open chat and opens another on click", () => {
    const { onSelect } = setup();
    expect(screen.getByRole("button", { name: "Rosacea prevalence" }).getAttribute("aria-current")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Metformin side effects" }));
    expect(onSelect).toHaveBeenCalledWith("b");
  });

  it("asks the page to delete (the page shows the confirmation); it never uses the browser's own confirm()", () => {
    const confirmSpy = vi.spyOn(window, "confirm");
    const { onDelete } = setup();
    fireEvent.click(screen.getByRole("button", { name: 'Delete chat "Metformin side effects"' }));
    expect(onDelete).toHaveBeenCalledWith(conversations[1]);
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it("keeps the delete button reachable without a mouse (visible on focus and on touch screens)", () => {
    setup();
    const cls = screen.getByRole("button", { name: 'Delete chat "Older question"' }).getAttribute("class") ?? "";
    expect(cls).toMatch(/focus-visible:opacity-100/);
    expect(cls).toMatch(/hover:none/);
  });

  it("says what to do when there are no chats, and when a search finds none", () => {
    const { rerender } = render(<ChatSidebar conversations={[]} activeId={null} search="" onSearch={vi.fn()} onSelect={vi.fn()} onNew={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByText(/No chats yet/)).toBeTruthy();
    rerender(<ChatSidebar conversations={[]} activeId={null} search="zzz" onSearch={vi.fn()} onSelect={vi.fn()} onNew={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByText("No chats match your search")).toBeTruthy();
  });

  it("starts a new chat and searches", () => {
    const { onNew, onSearch } = setup();
    fireEvent.click(screen.getByRole("button", { name: /New chat/ }));
    expect(onNew).toHaveBeenCalled();
    fireEvent.change(screen.getByPlaceholderText("Search chats..."), { target: { value: "met" } });
    expect(onSearch).toHaveBeenCalledWith("met");
  });
});

describe("the answer placeholder while the AI works", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const title = () => screen.getByRole("heading", { level: 3 }).textContent;

  it("starts plain, then shows the real seconds waited", () => {
    render(<PendingAssistantBubble />);
    expect(title()).toBe("Preparing your answer…");
    act(() => void vi.advanceTimersByTime(2_000));
    expect(title()).toBe("Preparing your answer…");
    act(() => void vi.advanceTimersByTime(3_000));
    expect(title()).toBe("Preparing your answer… 5s");
  });

  it("says so when an answer is slower than usual", () => {
    render(<PendingAssistantBubble />);
    act(() => void vi.advanceTimersByTime((SLOW_ANSWER_SECONDS + 1) * 1000));
    expect(title()).toMatch(/taking longer than usual/);
  });

  it("is announced as busy for assistive technology", () => {
    render(<PendingAssistantBubble />);
    expect(screen.getByRole("article", { name: "AI is preparing your answer" }).getAttribute("aria-busy")).toBe("true");
  });
});
