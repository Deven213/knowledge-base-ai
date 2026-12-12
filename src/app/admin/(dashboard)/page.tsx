"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FileText, FileUp, MessageSquare, Plug, Stethoscope } from "lucide-react";
import { UploadDialog } from "@/components/admin/UploadDialog";
import { DashboardSkeleton } from "@/components/dashboard/DashboardSkeleton";
import { documentSummary } from "@/components/dashboard/derive";
import { RecentConversations, RecentDocuments } from "@/components/dashboard/RecentActivity";
import { ReadinessCard, StatGrid } from "@/components/dashboard/ReadinessCard";
import { AiStatusCard, ShortcutList, WorkspaceCard, type Shortcut } from "@/components/dashboard/SidePanels";
import { useSession } from "@/components/dashboard/useSession";
import { useFeatures } from "@/components/features/FeatureProvider";
import { Alert, PageHeader, SectionCard } from "@/components/ui";
import { api } from "@/lib/api";
import { INTEGRATIONS_HREF } from "@/lib/integrations";
import { PROVIDER_LABELS, type ConversationSummaryDTO, type DocumentDTO, type StatsDTO } from "@/lib/types";

const DOCUMENTS_HREF = "/admin/documents";
const AI_SETTINGS_HREF = "/admin/ai-models";

interface Loaded {
  stats: StatsDTO;
  /** The document list; null when the Documents module is off or the list could not be loaded. */
  documents: DocumentDTO[] | null;
  /** Recent chats; null when Chat is off or they could not be loaded. */
  conversations: ConversationSummaryDTO[] | null;
}

export default function DashboardPage() {
  const features = useFeatures();
  const { session, can } = useSession();
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const withDocuments = features.documents;
  const withChat = features.chat;

  const load = useCallback(
    () =>
      // The numbers are the page; the recent lists are extras, so one of them failing does not take the page down.
      Promise.allSettled([
        api.stats(),
        withDocuments ? api.listDocuments() : Promise.resolve(null),
        withChat ? api.listConversations() : Promise.resolve(null),
      ]).then(([stats, documents, conversations]) => {
        if (stats.status === "rejected") {
          setError((stats.reason as Error).message || "Something went wrong.");
          return;
        }
        setError(null);
        setData({
          stats: stats.value,
          documents: documents.status === "fulfilled" ? documents.value : null,
          conversations: conversations.status === "fulfilled" ? conversations.value : null,
        });
      }),
    [withDocuments, withChat],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const summary = useMemo(() => (data ? documentSummary(data.stats, data.documents) : null), [data]);

  const canUpload = withDocuments && can("documents:write");
  const documentsHref = withDocuments ? DOCUMENTS_HREF : null;
  const openUpload = canUpload ? () => setUploadOpen(true) : null;

  const shortcuts: Shortcut[] = [];
  if (withChat) {
    shortcuts.push({
      key: "chat",
      title: "Open chat",
      description: summary && summary.searchable > 0 ? "Ask a question and get an answer with its sources" : "Upload a document first, then ask questions about it",
      icon: MessageSquare,
      href: "/chat",
    });
  }
  if (openUpload) shortcuts.push({ key: "upload", title: "Upload documents", description: "Add PDF, Word, text, spreadsheet or slide files", icon: FileUp, onClick: openUpload });
  if (withDocuments) shortcuts.push({ key: "documents", title: "Manage documents", description: "Search, review and remove what the AI answers from", icon: FileText, href: DOCUMENTS_HREF });
  if (features.sync_integrations && can("integrations:manage")) {
    shortcuts.push({ key: "integrations", title: "Connect a source", description: "Websites, Google Drive and OneDrive", icon: Plug, href: INTEGRATIONS_HREF });
  }
  // Strict on purpose: `can()` says yes while the session is loading, and this shortcut must never flash for a role that lacks it.
  if (features.consultations && session && can("consultations:use")) {
    shortcuts.push({ key: "consultations", title: "Record a consultation", description: "Draft a clinical note from a visit", icon: Stethoscope, href: "/admin/consultations" });
  }

  return (
    <>
      <PageHeader title="Dashboard" subtitle="Your knowledge base at a glance" />

      {error && !data && (
        <SectionCard>
          <Alert>
            <p className="font-medium">The dashboard could not be loaded.</p>
            <p className="mt-0.5">{error}</p>
          </Alert>
          <button
            type="button"
            className="btn btn-outline mt-3"
            onClick={() => {
              setError(null);
              void load();
            }}
          >
            Try again
          </button>
        </SectionCard>
      )}

      {!data && !error && <DashboardSkeleton />}

      {data && summary && (
        <div className="space-y-6">
          {!data.stats.activeProviderReady && (
            <Alert tone="amber">
              {PROVIDER_LABELS[data.stats.activeProvider]} is not fully configured, so chat can&apos;t answer yet.{" "}
              {features.ai_model_settings && (
                <Link href={AI_SETTINGS_HREF} className="font-medium underline">
                  Open AI Model Settings
                </Link>
              )}
            </Alert>
          )}

          <ReadinessCard summary={summary} documentsHref={documentsHref} onUpload={openUpload} canUpload={canUpload} />

          <StatGrid summary={summary} conversations={data.stats.conversations} questions={data.stats.questions} documentsHref={documentsHref} />

          {/* grid-cols-1 and min-w-0: a long conversation title or file name truncates instead of stretching the column past the screen. */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="min-w-0 space-y-6 lg:col-span-2">
              {withChat && <RecentConversations conversations={data.conversations} canAsk={summary.searchable > 0} />}
              {withDocuments && <RecentDocuments documents={data.documents} onUpload={openUpload} />}
            </div>
            <div className="min-w-0 space-y-6">
              <ShortcutList shortcuts={shortcuts} />
              <AiStatusCard stats={data.stats} settingsHref={features.ai_model_settings ? AI_SETTINGS_HREF : null} />
              {session && <WorkspaceCard session={session} />}
            </div>
          </div>
        </div>
      )}

      <UploadDialog open={uploadOpen} onClose={() => setUploadOpen(false)} onUploaded={() => void load()} />
    </>
  );
}
