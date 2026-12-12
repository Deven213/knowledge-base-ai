import { ChevronLeft, ChevronRight } from "lucide-react";

/** "Showing 1–25 of 139" with Previous / Next. The buttons appear only when there is more than one page. */
export function Pagination({
  page,
  pageSize,
  total,
  filtered,
  onPage,
}: {
  /** 1-based. */
  page: number;
  pageSize: number;
  total: number;
  /** True when a search or status filter is narrowing the list, so the count says "matching". */
  filtered: boolean;
  onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <nav aria-label="Pagination" className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3">
      <p className="text-sm text-slate-500 tabular-nums" aria-live="polite">
        Showing {from}–{to} of {total}
        {filtered ? " matching" : ""}
      </p>
      {pages > 1 && (
        <div className="flex items-center gap-2">
          <button type="button" className="btn btn-outline btn-sm min-h-9" disabled={page <= 1} onClick={() => onPage(page - 1)}>
            <ChevronLeft className="h-4 w-4" aria-hidden /> Previous
          </button>
          <span className="text-sm text-slate-500 tabular-nums">
            Page {page} of {pages}
          </span>
          <button type="button" className="btn btn-outline btn-sm min-h-9" disabled={page >= pages} onClick={() => onPage(page + 1)}>
            Next <ChevronRight className="h-4 w-4" aria-hidden />
          </button>
        </div>
      )}
    </nav>
  );
}
