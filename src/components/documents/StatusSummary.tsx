import { ProgressBar } from "@/components/ui";
import { STATE_META, type StatusFilter } from "./model";
import { STATE_ICONS } from "./StatusBadge";

const CHIPS: { key: StatusFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "ready", label: STATE_META.ready.label },
  { key: "processing", label: STATE_META.processing.label },
  { key: "failed", label: STATE_META.failed.label },
  { key: "reindex", label: STATE_META.reindex.label },
];

/**
 * The top of the Documents list: how many documents the AI can search, and one chip per status with its count. A chip is a filter
 * (it shows only those documents) and says so to assistive technology with aria-pressed. Counts cover every document, not the search.
 */
export function StatusSummary({
  counts,
  filter,
  onFilter,
}: {
  counts: Record<StatusFilter, number>;
  filter: StatusFilter;
  onFilter: (next: StatusFilter) => void;
}) {
  const { all, ready } = counts;
  const allReady = all > 0 && ready === all;
  const pct = all > 0 ? (ready / all) * 100 : 0;
  return (
    <div className="px-5 pt-4 pb-3">
      <p className="text-sm font-medium text-slate-900" aria-live="polite">
        {all === 0
          ? "No documents yet."
          : allReady
            ? `All ${all} ${all === 1 ? "document is" : "documents are"} ready for AI search.`
            : `${ready} of ${all} ${all === 1 ? "document is" : "documents are"} ready for AI search.`}
      </p>
      <ProgressBar className="mt-2" value={pct} tone={allReady ? "good" : "brand"} label="Documents ready for AI search" />
      <div role="group" aria-label="Filter by status" className="mt-3 flex flex-wrap gap-2">
        {CHIPS.map(({ key, label }) => {
          const selected = filter === key;
          const Icon = key === "all" ? null : STATE_ICONS[key];
          const n = counts[key];
          return (
            <button
              key={key}
              type="button"
              aria-pressed={selected}
              onClick={() => onFilter(key)}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 ${
                selected
                  ? "border-brand-500 bg-brand-50 text-brand-700"
                  : `border-slate-200 bg-white hover:bg-slate-50 ${n === 0 && key !== "all" ? "text-slate-500" : "text-slate-700"}`
              }`}
            >
              {Icon && <Icon className="h-3.5 w-3.5" aria-hidden />}
              {label} <span className="tabular-nums text-slate-500">{n}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
