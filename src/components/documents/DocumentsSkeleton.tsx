import { Skeleton } from "@/components/ui";

/** The Documents list while it loads: the same bands as the real thing (summary and chips, toolbar, rows), so nothing jumps. */
export function DocumentsSkeleton({ desktop }: { desktop: boolean }) {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">Loading documents…</span>
      <div className="px-5 pt-4 pb-3">
        <Skeleton className="h-4 w-64 max-w-full" />
        <Skeleton className="mt-3 h-1.5 w-full" />
        <div className="mt-3 flex flex-wrap gap-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-9 w-24 rounded-full" />
          ))}
        </div>
      </div>
      <div className="flex flex-wrap gap-3 border-t border-slate-100 px-5 py-3">
        <Skeleton className="h-9 w-full sm:w-64" />
        <Skeleton className="h-9 w-40" />
      </div>
      <ul className="divide-y divide-slate-100 border-t border-slate-100" aria-hidden>
        {Array.from({ length: 8 }, (_, i) => (
          <li key={i} className="flex items-center gap-4 px-5 py-3.5">
            <Skeleton className="h-4 w-4 shrink-0" />
            <div className="min-w-0 flex-1">
              <Skeleton className="h-4 w-3/5" />
              {!desktop && <Skeleton className="mt-2 h-3 w-4/5" />}
            </div>
            {desktop && (
              <>
                <Skeleton className="h-4 w-12" />
                <Skeleton className="h-4 w-16" />
                <Skeleton className="h-4 w-20" />
              </>
            )}
            <Skeleton className="h-5 w-20 rounded-full" />
          </li>
        ))}
      </ul>
    </div>
  );
}
