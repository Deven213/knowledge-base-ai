"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { FileUp, Menu, MessageCircle, Upload, X } from "lucide-react";
import { ChatSidebar } from "@/components/chat/ChatSidebar";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useFeatures } from "@/components/features/FeatureProvider";
import { Composer, useAttachments } from "@/components/chat/Composer";
import { describeSource, KnowledgeSourcePicker, SourceIcon } from "@/components/chat/KnowledgeSourcePicker";
import { UserDetailsModal } from "@/components/chat/UserDetailsModal";
import { AssistantBubble, FailedAssistantBubble, PendingAssistantBubble, UserBubble } from "@/components/chat/MessageBubble";
import { APP_NAME } from "@/components/Logo";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { Alert, Modal, Skeleton, Spinner } from "@/components/ui";
import { api } from "@/lib/api";
import { loadProfile, markPrompted, saveProfile, type UserChatProfile } from "@/lib/chat/user-chat-profile";
import { ALL_SCOPE, scopeKey, sourceCountLabel, type KnowledgeScope, type KnowledgeSourceDTO } from "@/lib/knowledge-scope";
import { DEFAULT_LANGUAGE, LANGUAGE_CODES } from "@/lib/languages";
import type { AISettingsDTO, AttachmentDTO, ConversationSummaryDTO, MessageDTO } from "@/lib/types";

/** A question whose answer failed: shown once, as the question plus ONE failed response with Try again. */
interface FailedMessage {
  question: string;
  createdAt: string;
  attachments: AttachmentDTO[];
  error: string;
}

interface PendingMessage {
  question: string;
  createdAt: string;
  attachments: AttachmentDTO[];
  previews: Record<string, string>;
}

const hasFiles = (e: React.DragEvent) => e.dataTransfer.types.includes("Files");

const LANGUAGE_PREF = "kb.language";

/**
 * `/chat?source=…` (from an integration page, the sidebar or Documents): "all", "website",
 * "website:<host>", "google_drive", "onedrive" or "document:<id>". Returns the matching source.
 */
function sourceFromHint(hint: string, sources: KnowledgeSourceDTO[]): KnowledgeSourceDTO | undefined {
  const [type, value] = [hint.split(":")[0], hint.slice(hint.indexOf(":") + 1)];
  const hasValue = hint.includes(":");
  return sources
    .filter((s) => s.scope.type === type)
    .filter((s) => {
      if (!hasValue) return true;
      if (s.scope.type === "website") return s.scope.host === value.toLowerCase().replace(/^www\./, "");
      if (s.scope.type === "document") return s.scope.documentId === value;
      return true;
    })
    .sort((a, b) => b.count - a.count)[0];
}

const HINT_NAMES: Record<string, string> = { website: "This website", google_drive: "Google Drive", onedrive: "OneDrive", document: "This document" };

export default function ChatPage() {
  /** "Chat with" options (null until loaded) and the current conversation's source. */
  const [sources, setSources] = useState<KnowledgeSourceDTO[] | null>(null);
  const [scope, setScope] = useState<KnowledgeScope>(ALL_SCOPE);
  const [scopeChange, setScopeChange] = useState<KnowledgeScope | null>(null);
  const [changingScope, setChangingScope] = useState(false);
  const hintApplied = useRef(false);
  const [ai, setAi] = useState<AISettingsDTO | null>(null);
  const [conversations, setConversations] = useState<ConversationSummaryDTO[]>([]);
  const [search, setSearch] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageDTO[]>([]);
  const [loadingConversation, setLoadingConversation] = useState(false);
  const [pending, setPending] = useState<PendingMessage | null>(null);
  const [failed, setFailed] = useState<FailedMessage | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** Session-only image thumbnails for sent messages (images themselves are never stored). */
  const [previews, setPreviews] = useState<Record<string, Record<string, string>>>({});
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);
  const attachments = useAttachments();
  const features = useFeatures();
  const kbAvailable = features.knowledge_base;
  const [language, setLanguage] = useState(DEFAULT_LANGUAGE);
  /** Optional details for this browser session (sessionStorage only; never sent to the AI). */
  const [profile, setProfile] = useState<UserChatProfile | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  /** Voice features available to this workspace (nothing is generated until the user asks). */
  const [voice, setVoice] = useState<{ tts: boolean; stt: boolean }>({ tts: false, stt: false });
  useEffect(() => {
    api
      .voiceSettings()
      .then((v) => setVoice({ tts: v.tts.enabled, stt: v.stt.enabled }))
      .catch(() => setVoice({ tts: false, stt: false }));
  }, []);

  // The optional details are never forced on anyone: chat opens ready to type, and "Add your details" under the box opens the sheet.
  useEffect(() => {
    const saved = loadProfile();
    if (saved) queueMicrotask(() => setProfile(saved));
  }, []);

  // New answers start in the language last chosen on any response (per browser; English by default).
  // Read after mount to keep server and client HTML identical.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(LANGUAGE_PREF);
      if (saved && LANGUAGE_CODES.includes(saved)) queueMicrotask(() => setLanguage(saved));
    } catch {
      /* storage unavailable */
    }
  }, []);

  function changeLanguage(code: string) {
    setLanguage(code);
    try {
      localStorage.setItem(LANGUAGE_PREF, code);
    } catch {
      /* non-essential */
    }
  }
  function closeDetails() {
    markPrompted(); // remembered for this session (it can be reopened from below the input)
    setDetailsOpen(false);
    document.getElementById("chat-input")?.focus(); // the input is outside the sheet, so it can take focus right away
  }

  function saveDetails(next: UserChatProfile) {
    saveProfile(next);
    setProfile(Object.keys(next).length ? next : null);
    // The only detail used by the app: a preferred language becomes the default answer language.
    if (next.preferredLanguage) changeLanguage(next.preferredLanguage);
    closeDetails();
  }

  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<string[] | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  /** The chat waiting for the person to confirm its deletion (null = no dialog). */
  const [chatToDelete, setChatToDelete] = useState<ConversationSummaryDTO | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  // `/chat?conversation=<id>` (a link from the dashboard's recent activity) opens that chat. Read once, then the address is cleaned.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("conversation");
    if (!id) return;
    window.history.replaceState(null, "", window.location.pathname);
    void openConversation(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);

  const refreshConversations = useCallback(
    (q: string) =>
      api
        .listConversations(q)
        .then(setConversations)
        .catch(() => {}),
    [],
  );

  // Initial load: documents (only with the Knowledge Base on), AI settings, then suggestions (may call the LLM once).
  useEffect(() => {
    Promise.all([kbAvailable ? api.knowledgeSources() : Promise.resolve([]), api.getAISettings()])
      .then(([list, settings]) => {
        setSources(list);
        setAi(settings);
        // Opened for a specific source (?source=…): select it, once.
        const hint = new URLSearchParams(window.location.search).get("source");
        if (hint && !hintApplied.current) {
          hintApplied.current = true;
          const match = sourceFromHint(hint, list);
          if (match) setScope(match.scope);
          else if (hint !== "all") setNotice(`${HINT_NAMES[hint.split(":")[0]!] ?? "That source"} has no indexed content yet, so this chat uses All Knowledge Base.`);
          window.history.replaceState(null, "", window.location.pathname);
        }
      })
      .catch((err: Error) => setError(err.message));
    (kbAvailable ? api.suggestions() : Promise.resolve([]))
      .then(setSuggestions)
      .catch(() => setSuggestions([]));
  }, [kbAvailable]);

  // Debounced server-side chat search.
  useEffect(() => {
    const t = setTimeout(() => void refreshConversations(search), search ? 250 : 0);
    return () => clearTimeout(t);
  }, [search, refreshConversations]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, pending]);

  function releasePreviews() {
    Object.values(previews).forEach((byName) => Object.values(byName).forEach((url) => URL.revokeObjectURL(url)));
    setPreviews({});
  }

  function newChat() {
    releasePreviews();
    setFailed(null);
    setScope(ALL_SCOPE); // a new chat starts with All Knowledge Base; the selector can change it before asking
    setActiveId(null);
    setMessages([]);
    setError(null);
    setNotice(null);
    setSidebarOpen(false);
    document.getElementById("chat-input")?.focus();
  }

  async function openConversation(id: string) {
    setSidebarOpen(false);
    if (id === activeId) return;
    releasePreviews();
    setFailed(null);
    setActiveId(id);
    setError(null);
    setNotice(null);
    setLoadingConversation(true);
    try {
      const conversation = await api.getConversation(id);
      setMessages(conversation.messages);
      setScope(conversation.knowledgeScope ?? ALL_SCOPE); // restore the chat's own source
    } catch (err) {
      setError((err as Error).message);
      setMessages([]);
    } finally {
      setLoadingConversation(false);
    }
  }

  /** Runs when the person confirms in the dialog. A failure is thrown so the dialog shows it and stays open. */
  async function deleteConversation(c: ConversationSummaryDTO) {
    await api.deleteConversation(c.id);
    if (c.id === activeId) newChat();
    void refreshConversations(search);
    setChatToDelete(null);
  }

  async function ask(text: string) {
    const question = text.trim();
    const items = attachments.items;
    if ((!question && items.length === 0) || pending) return;

    const sentPreviews = Object.fromEntries(items.filter((i) => i.previewUrl).map((i) => [i.file.name, i.previewUrl!]));
    setError(null);
    setFailed(null);
    setNotice(null);
    setInput("");
    attachments.clear(); // keeps preview URLs alive for the message bubble
    setPending({
      question,
      createdAt: new Date().toISOString(),
      attachments: items.map((i) => ({ name: i.file.name, kind: i.kind, mediaType: i.file.type, sizeBytes: i.file.size })),
      previews: sentPreviews,
    });

    const controller = new AbortController();
    controllerRef.current = controller;
    try {
      const res = await api.ask(
        {
          question,
          language,
          conversationId: activeId ?? undefined,
          knowledgeScope: kbAvailable ? scope : undefined,
          files: items.map((i) => i.file),
          addToKnowledgeBase: items.flatMap((i, index) => (i.addToKnowledgeBase ? [index] : [])),
        },
        controller.signal,
      );
      setActiveId(res.conversationId);
      setMessages((prev) => [...prev, res.userMessage, res.assistantMessage]);
      if (Object.keys(sentPreviews).length) setPreviews((p) => ({ ...p, [res.userMessage.id]: sentPreviews }));
      void refreshConversations(search);
      if (kbAvailable && items.some((i) => i.addToKnowledgeBase)) void api.knowledgeSources().then(setSources);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") setNotice("Stopped. Your message is back in the box below.");
      else
        setFailed({
          question,
          createdAt: new Date().toISOString(),
          attachments: items.map((i) => ({ name: i.file.name, kind: i.kind, mediaType: i.file.type, sizeBytes: i.file.size })),
          error: (err as Error).message,
        });
      // Let the user retry without retyping or re-attaching.
      setInput(question);
      attachments.restore(items);
    } finally {
      controllerRef.current = null;
      setPending(null);
    }
  }

  /** A new chat just switches source; a chat with messages asks first, so sources are never mixed silently. */
  function selectScope(next: KnowledgeScope) {
    if (activeId && messages.length > 0) setScopeChange(next);
    else setScope(next);
  }

  async function confirmScopeChange() {
    if (!scopeChange || !activeId) return;
    setChangingScope(true);
    try {
      await api.setConversationScope(activeId, scopeChange);
      setScope(scopeChange);
      setScopeChange(null);
    } catch (err) {
      setError((err as Error).message);
      setScopeChange(null);
    } finally {
      setChangingScope(false);
    }
  }

  // The selected source, always shown; a source whose documents were removed stays visible (0 documents).
  const allSource: KnowledgeSourceDTO = sources?.[0] ?? { key: "all", scope: ALL_SCOPE, label: "All Knowledge Base", count: 0 };
  const selectedSource: KnowledgeSourceDTO = sources?.find((s) => s.key === scopeKey(scope)) ?? {
    key: scopeKey(scope),
    scope,
    label: scope.type === "website" ? scope.host : scope.type === "google_drive" ? "Google Drive" : scope.type === "onedrive" ? "OneDrive" : scope.type === "all" ? "All Knowledge Base" : "Removed document",
    count: 0,
  };
  const pendingSource = scopeChange ? sources?.find((s) => s.key === scopeKey(scopeChange)) : undefined;
  const sourceText = describeSource(selectedSource);
  const totalDocuments = allSource.count;

  const activeProvider = ai?.providers.find((p) => p.provider === ai.activeProvider);
  const showWelcome = messages.length === 0 && !pending && !loadingConversation;

  return (
    <div className="flex h-dvh overflow-hidden bg-slate-50 text-slate-900">
      {/* History sidebar */}
      <aside className="hidden w-72 shrink-0 border-r border-slate-200 lg:block">
        <ChatSidebar
          conversations={conversations}
          activeId={activeId}
          search={search}
          onSearch={setSearch}
          onSelect={(id) => void openConversation(id)}
          onNew={newChat}
          onDelete={setChatToDelete}
        />
      </aside>
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setSidebarOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-80 max-w-[85vw] shadow-xl">
            <button
              type="button"
              className="btn btn-ghost absolute top-4 right-3 z-10 p-1.5"
              aria-label="Close chat history"
              onClick={() => setSidebarOpen(false)}
            >
              <X className="h-4 w-4" />
            </button>
            <ChatSidebar
              conversations={conversations}
              activeId={activeId}
              search={search}
              onSearch={setSearch}
              onSelect={(id) => void openConversation(id)}
              onNew={newChat}
              onDelete={(c) => {
                setSidebarOpen(false);
                setChatToDelete(c);
              }}
            />
          </aside>
        </div>
      )}

      {/* Conversation */}
      <main
        className="relative flex min-w-0 flex-1 flex-col"
        onDragEnter={(e) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          dragDepth.current += 1;
          setDragging(true);
        }}
        onDragOver={(e) => {
          if (hasFiles(e)) e.preventDefault();
        }}
        onDragLeave={() => {
          dragDepth.current = Math.max(0, dragDepth.current - 1);
          if (dragDepth.current === 0) setDragging(false);
        }}
        onDrop={(e) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          dragDepth.current = 0;
          setDragging(false);
          if (!pending) attachments.addFiles([...e.dataTransfer.files]);
        }}
      >
        {dragging && (
          <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-white/80 p-6 backdrop-blur-sm">
            <div className="flex h-full w-full flex-col items-center justify-center rounded-3xl border-2 border-dashed border-blue-400 bg-blue-50/60 text-center">
              <FileUp className="mb-3 h-10 w-10 text-blue-500" />
              <p className="text-lg font-semibold text-slate-800">Drop files here</p>
              <p className="mt-1 text-sm text-slate-500">Documents or images · attached to this message only</p>
            </div>
          </div>
        )}
        <header className="flex items-center gap-2 border-b border-slate-200 bg-white px-3 py-2 sm:px-5">
          <button type="button" className="btn btn-ghost p-2 lg:hidden" aria-label="Open chat history" onClick={() => setSidebarOpen(true)}>
            <Menu className="h-5 w-5" />
          </button>
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {kbAvailable && sources && (
              <>
                <span className="hidden shrink-0 text-sm font-medium text-slate-500 sm:inline">Chat with:</span>
                <KnowledgeSourcePicker sources={sources} selected={selectedSource} onSelect={selectScope} disabled={!!pending} />
              </>
            )}
          </div>
          <ThemeToggle />
        </header>

        <div className="flex-1 overflow-y-auto">
          <div className="mx-auto max-w-5xl space-y-5 px-4 py-6 sm:px-6">
            {activeProvider && !activeProvider.ready && (
              <Alert tone="amber">
                {activeProvider.label} isn&apos;t configured yet (
                {!activeProvider.key.configured ? `add ${activeProvider.key.envVar} to .env` : "set a model ID"}).{" "}
                {features.ai_model_settings && (
                  <Link href="/admin/ai-models" className="font-medium underline">
                    Open AI Model Settings
                  </Link>
                )}
              </Alert>
            )}

            {showWelcome && !kbAvailable && (
              <div className="card mx-auto flex max-w-xl flex-col items-center px-6 py-10 text-center">
                <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
                  <Upload className="h-5 w-5" />
                </div>
                <p className="font-medium">The Knowledge Base is turned off</p>
                <p className="mt-1 max-w-md text-sm text-slate-500">
                  Chat can&apos;t search your documents right now. You can still attach files or images to a message and ask about them.
                </p>
              </div>
            )}

            {showWelcome && kbAvailable && sources && totalDocuments === 0 && ai && (
              <div className="card mx-auto flex max-w-xl flex-col items-center px-6 py-10 text-center">
                <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
                  <Upload className="h-5 w-5" />
                </div>
                <p className="font-medium">No documents yet</p>
                <p className="mt-1 text-sm text-slate-500">Upload PDF, DOCX or TXT files to start asking questions.</p>
                {features.documents && (
                  <Link href="/admin/documents" className="btn btn-dark mt-4">
                    Go to Documents
                  </Link>
                )}
              </div>
            )}

            {showWelcome && kbAvailable && totalDocuments > 0 && (
              <section className="mx-auto max-w-2xl pt-6 text-center sm:pt-14">
                <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                  <MessageCircle className="h-5 w-5" aria-hidden />
                </div>
                <h2 className="text-2xl font-semibold tracking-tight text-slate-900">What would you like to know?</h2>
                <p className="mt-1.5 text-sm text-slate-500">Ask about your documents. Answers show the pages they came from.</p>
                {suggestions === null ? (
                  <div className="mt-8 space-y-2" role="status" aria-label="Finding questions to try">
                    {[0, 1, 2].map((i) => (
                      <Skeleton key={i} className="h-11 w-full rounded-lg" />
                    ))}
                  </div>
                ) : (
                  suggestions.length > 0 && (
                    <div className="mt-8 text-left">
                      <p className="mb-2 text-xs font-medium text-slate-500">Try asking</p>
                      <ul className="space-y-2">
                        {suggestions.map((q) => (
                          <li key={q}>
                            <button
                              type="button"
                              onClick={() => void ask(q)}
                              className="flex w-full items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-3.5 py-3 text-left text-sm text-slate-700 transition-colors hover:border-brand-500/50 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
                            >
                              <MessageCircle className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                              {q}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )
                )}
              </section>
            )}

            {loadingConversation && (
              <div className="space-y-4" role="status" aria-label="Opening chat">
                <Skeleton className="ml-auto h-10 w-2/5 rounded-2xl" />
                <Skeleton className="h-40 w-full max-w-4xl rounded-xl" />
              </div>
            )}

            {messages.map((m) =>
              m.role === "user" ? (
                <UserBubble key={m.id} message={m} previews={previews[m.id]} />
              ) : (
                <AssistantBubble
                  key={m.id}
                  message={m}
                  // A language change updates this same message in place; nothing is added to the chat.
                  onMessageUpdate={(updated) => setMessages((prev) => prev.map((x) => (x.id === updated.id ? updated : x)))}
                  onLanguageChosen={changeLanguage}
                  ttsEnabled={voice.tts}
                />
              ),
            )}

            {pending && (
              <>
                <UserBubble
                  message={{ content: pending.question, createdAt: pending.createdAt, attachments: pending.attachments }}
                  previews={pending.previews}
                />
                <PendingAssistantBubble />
              </>
            )}

            {failed && !pending && (
              <>
                <UserBubble message={{ content: failed.question, createdAt: failed.createdAt, attachments: failed.attachments }} />
                {/* The question and its attachments are also back in the composer, so it can be edited instead. */}
                <FailedAssistantBubble message={failed.error} onRetry={() => void ask(failed.question)} />
              </>
            )}

            {notice && <Alert tone="amber">{notice}</Alert>}
            {error && <Alert>{error}</Alert>}
            <div ref={endRef} />
          </div>
        </div>

        <UserDetailsModal open={detailsOpen} initial={profile} onSave={saveDetails} onDismiss={closeDetails} />

        {/* Deleting a chat is confirmed in the page (a browser's own confirm() is not shown by every browser, which left the button dead). */}
        {chatToDelete && (
          <ConfirmDialog
            key={chatToDelete.id}
            title="Delete this chat?"
            confirmLabel="Delete chat"
            tone="danger"
            onConfirm={() => deleteConversation(chatToDelete)}
            onCancel={() => setChatToDelete(null)}
          >
            <p className="text-sm text-slate-600">
              <span className="font-semibold text-slate-800">{chatToDelete.title}</span> and all of its answers will be removed. This can&apos;t be undone.
            </p>
          </ConfirmDialog>
        )}

        <Modal
          open={!!scopeChange}
          title="Change knowledge source for this chat?"
          onClose={() => !changingScope && setScopeChange(null)}
          footer={
            <>
              <button type="button" className="btn btn-outline" disabled={changingScope} onClick={() => setScopeChange(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-dark" disabled={changingScope} onClick={() => void confirmScopeChange()}>
                {changingScope && <Spinner />} Change
              </button>
            </>
          }
        >
          <p className="text-sm text-slate-600">
            This chat uses <span className="font-semibold text-slate-800">{selectedSource.label}</span>. After the change, new questions will use only{" "}
            <span className="font-semibold text-slate-800">{pendingSource?.label ?? "the new source"}</span>
            {pendingSource ? ` (${sourceCountLabel(pendingSource)})` : ""}. Earlier answers keep their original sources.
          </p>
          <p className="mt-2 text-sm text-slate-500">To keep this chat as it is, cancel and start a new chat instead.</p>
        </Modal>

        <Composer
          value={input}
          onChange={setInput}
          attachments={attachments}
          onSend={() => void ask(input)}
          onStop={() => controllerRef.current?.abort()}
          busy={!!pending}
          imageInputSupported={activeProvider?.capabilities.imageInput ?? true}
          placeholder={kbAvailable ? sourceText.placeholder : undefined}
          voiceInputEnabled={voice.stt}
          voiceLanguage={language}
          header={
            kbAvailable && sources ? (
              <p className="mb-1.5 flex min-w-0 items-center gap-1.5 px-1 text-xs text-slate-500" aria-live="polite">
                <SourceIcon type={selectedSource.scope.type} size="sm" />
                <span className="truncate">{sourceText.indicator}</span>
                {selectedSource.count === 0 && <span className="shrink-0 text-amber-700">· nothing indexed yet, so answers can&apos;t use it</span>}
              </p>
            ) : undefined
          }
          footer={
            <p className="mt-1.5 text-center text-[11px] text-slate-500">
              {APP_NAME} · Answers are generated from your documents and may contain mistakes. Check the cited sources. ·{" "}
              <button type="button" onClick={() => setDetailsOpen(true)} className="font-medium text-slate-500 underline-offset-2 hover:text-slate-700 hover:underline">
                {profile ? "Edit your details" : "Add your details"}
              </button>
            </p>
          }
        />
      </main>
    </div>
  );
}
