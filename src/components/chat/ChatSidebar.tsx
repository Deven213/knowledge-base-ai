"use client";

import Link from "next/link";
import { useMemo } from "react";
import { LayoutDashboard, Plus, Search, Trash2 } from "lucide-react";
import { LogoutButton } from "../LogoutButton";
import type { ConversationSummaryDTO } from "@/lib/types";
import { Logo } from "../Logo";

function dayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function groupLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (dayKey(iso) === dayKey(today.toISOString())) return "Today";
  if (dayKey(iso) === dayKey(yesterday.toISOString())) return "Yesterday";
  return d.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
}

interface Props {
  conversations: ConversationSummaryDTO[];
  activeId: string | null;
  search: string;
  onSearch: (q: string) => void;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (c: ConversationSummaryDTO) => void;
}

/** The list of past chats, newest first, grouped by day under quiet headings. Deleting asks for confirmation in the page (onDelete). */
export function ChatSidebar({ conversations, activeId, search, onSearch, onSelect, onNew, onDelete }: Props) {
  const groups = useMemo(() => {
    const map = new Map<string, ConversationSummaryDTO[]>();
    for (const c of conversations) {
      const label = groupLabel(c.updatedAt);
      map.set(label, [...(map.get(label) ?? []), c]);
    }
    return [...map.entries()];
  }, [conversations]);

  return (
    <div className="flex h-full flex-col bg-white">
      <div className="px-4 pt-5 pb-3">
        <Logo />
      </div>
      <div className="space-y-2 px-3">
        <button type="button" onClick={onNew} className="btn btn-dark w-full">
          <Plus className="h-4 w-4" /> New chat
        </button>
        <label className="relative block">
          <span className="sr-only">Search chats</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Search chats..." value={search} onChange={(e) => onSearch(e.target.value)} />
        </label>
      </div>

      <nav className="mt-3 flex-1 overflow-y-auto px-2 pb-3" aria-label="Chat history">
        {groups.map(([label, items]) => (
          <section key={label} className="mb-3" aria-label={label}>
            <h3 className="px-2 pt-1 pb-1 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">{label}</h3>
            <ul>
              {items.map((c) => (
                <li key={c.id} className="group relative">
                  <button
                    type="button"
                    onClick={() => onSelect(c.id)}
                    aria-current={c.id === activeId ? "true" : undefined}
                    className={`block w-full truncate rounded-lg py-2 pr-9 pl-2.5 text-left text-sm transition-colors ${
                      c.id === activeId ? "bg-brand-50 font-medium text-brand-700" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                    }`}
                    title={c.title}
                  >
                    {c.title}
                  </button>
                  {/* Hidden until hover or focus with a mouse; always visible on a touch screen, where there is no hover. */}
                  <button
                    type="button"
                    onClick={() => onDelete(c)}
                    aria-label={`Delete chat "${c.title}"`}
                    className="absolute top-1/2 right-1 -translate-y-1/2 rounded-md p-1.5 text-slate-400 opacity-0 group-hover:opacity-100 hover:bg-red-50 hover:text-red-600 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <p className="py-4 text-center text-xs text-slate-500">
          {conversations.length === 0 ? (search ? "No chats match your search" : "No chats yet. Ask your first question.") : "You've reached the end"}
        </p>
      </nav>

      <div className="flex items-center gap-1 border-t border-slate-200 py-2 pr-2">
        <Link href="/admin" className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900">
          <LayoutDashboard className="h-4 w-4 shrink-0 text-slate-400" />
          Dashboard
        </Link>
        <LogoutButton compact />
      </div>
    </div>
  );
}
