import { CheckCircle2, Clock, RefreshCw, XCircle, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui";
import type { DocumentDTO } from "@/lib/types";
import { docState, STATE_META, type DocState } from "./model";

export const STATE_ICONS: Record<DocState, LucideIcon> = {
  ready: CheckCircle2,
  processing: Clock,
  failed: XCircle,
  reindex: RefreshCw,
};

/** The status of one document, always as words (Indexed / Processing / Failed / Re-index needed), with an icon as a second cue. */
export function StatusBadge({ doc }: { doc: DocumentDTO }) {
  const state = docState(doc);
  const Icon = STATE_ICONS[state];
  return (
    <Badge tone={STATE_META[state].tone}>
      <Icon className="h-3 w-3" aria-hidden />
      {STATE_META[state].label}
    </Badge>
  );
}
