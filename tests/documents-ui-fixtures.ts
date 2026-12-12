// Shared data for the dashboard, documents and upload component tests.
import { resolveFeatures, toAvailability, type FeatureKey } from "@/lib/features";
import type { ConversationSummaryDTO, DocumentDTO, OrgRole, SessionDTO, StatsDTO } from "@/lib/types";

export function doc(id: string, filename: string, over: Partial<DocumentDTO> = {}): DocumentDTO {
  return {
    id,
    filename,
    mimeType: "application/pdf",
    sizeBytes: 2048,
    pageCount: 4,
    status: "ready",
    error: null,
    chunkCount: 7,
    indexCurrent: true,
    source: null,
    createdAt: "2026-10-08T10:00:00.000Z",
    ...over,
  };
}

export const failedDoc = (id: string, filename: string, error = "No selectable text found in this PDF.") =>
  doc(id, filename, { status: "failed", error, pageCount: null, chunkCount: 0 });

export const processingDoc = (id: string, filename: string) => doc(id, filename, { status: "processing", pageCount: null, chunkCount: 0 });

export const staleDoc = (id: string, filename: string) => doc(id, filename, { indexCurrent: false });

export function stats(over: Partial<StatsDTO> & { documents?: Partial<StatsDTO["documents"]> } = {}): StatsDTO {
  const { documents, ...rest } = over;
  return {
    documents: { total: 0, ready: 0, failed: 0, chunks: 0, bytes: 0, ...documents },
    conversations: 0,
    questions: 0,
    activeProvider: "gemini",
    activeProviderReady: true,
    activeModel: "gemini-2.5-flash",
    embeddingModel: "Xenova/bge-small-en-v1.5",
    ...rest,
  };
}

export function conversation(id: string, title: string, updatedAt: string, messageCount = 2): ConversationSummaryDTO {
  return { id, title, knowledgeScope: null, messageCount, createdAt: updatedAt, updatedAt };
}

const PERMS: Record<OrgRole, string[]> = {
  viewer: ["chat", "documents:read"],
  member: ["chat", "documents:read", "documents:write"],
  doctor: ["chat", "documents:read", "consultations:use"],
  admin: ["chat", "documents:read", "documents:write", "documents:delete", "integrations:manage", "members:manage"],
  owner: ["chat", "documents:read", "documents:write", "documents:delete", "integrations:manage", "members:manage"],
};

export function session(role: OrgRole = "owner", workspace = "Demo workspace"): SessionDTO {
  return {
    user: { id: "u1", email: "owner@demo.test", displayName: null, isPlatformAdmin: false },
    passwordChangeRequired: false,
    passwordUpgradeRecommended: false,
    organization: { id: "o1", name: workspace, slug: "demo", role },
    organizations: [{ id: "o1", name: workspace, slug: "demo", role }],
    permissions: PERMS[role],
  };
}

/** Feature availability for a test: everything at its default, with the given switches changed. */
export const availability = (enabled: Partial<Record<FeatureKey, boolean>> = {}) => toAvailability(resolveFeatures(enabled));

/** n documents named "Doc 01.pdf"…, newest last so "newest first" reverses them. */
export function manyDocs(n: number): DocumentDTO[] {
  return Array.from({ length: n }, (_, i) => {
    const k = String(i + 1).padStart(2, "0");
    return doc(`d${k}`, `Doc ${k}.pdf`, { createdAt: new Date(Date.UTC(2026, 9, 1 + i, 10)).toISOString(), sizeBytes: (i + 1) * 1000, pageCount: i + 1 });
  });
}
