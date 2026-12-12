import { Skeleton } from "@/components/ui";

function CardSkeleton({ rows }: { rows: number }) {
  return (
    <div className="card">
      <div className="px-5 pt-4 pb-3">
        <Skeleton className="h-4 w-40" />
      </div>
      <div className="divide-y divide-slate-100 border-t border-slate-100">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center gap-3 px-5 py-3.5">
            <Skeleton className="h-4 w-4 shrink-0" />
            <Skeleton className="h-4 w-3/5" />
            <Skeleton className="ml-auto h-4 w-14" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** The dashboard while it loads: the same blocks in the same places (readiness, six numbers, two columns), so nothing jumps. */
export function DashboardSkeleton() {
  return (
    <div role="status" aria-live="polite" className="space-y-6">
      <span className="sr-only">Loading the dashboard…</span>
      <div className="card px-5 py-5">
        <Skeleton className="h-5 w-72 max-w-full" />
        <Skeleton className="mt-3 h-1.5 w-full" />
        <Skeleton className="mt-3 h-4 w-80 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="card p-4">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="mt-3 h-6 w-16" />
            <Skeleton className="mt-3 h-3 w-32 max-w-full" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-6 lg:col-span-2">
          <CardSkeleton rows={4} />
          <CardSkeleton rows={4} />
        </div>
        <div className="min-w-0 space-y-6">
          <CardSkeleton rows={3} />
          <CardSkeleton rows={3} />
        </div>
      </div>
    </div>
  );
}
