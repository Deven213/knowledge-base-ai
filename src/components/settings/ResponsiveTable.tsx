"use client";

import type { ReactNode } from "react";
import { Skeleton, TableFrame } from "../ui";
import { useIsWide } from "./useMediaQuery";

export interface TableColumn<T> {
  id: string;
  /** The column heading. For a column of buttons give a visually hidden one: `<span className="sr-only">Actions</span>`. */
  header: ReactNode;
  cell: (row: T) => ReactNode;
  /** Classes for both the heading and the cells of this column (alignment, width). */
  className?: string;
}

/**
 * A list that is a table from `md` up and a stack of cards below, drawn once (never both, so no control appears twice).
 * It sits edge to edge inside a `SectionCard flush`. The table lives in a `TableFrame`, so even a wide one can never make the page
 * scroll sideways. `onRowClick` makes the whole row clickable for a mouse; keyboard and screen-reader users still use the control
 * inside the row (give it an accessible name), so the row itself is not a second tab stop.
 */
export function ResponsiveTable<T>({
  label,
  rows,
  getKey,
  columns,
  renderCard,
  onRowClick,
}: {
  /** What the list is, for screen readers ("Members of Acme"). */
  label: string;
  rows: T[];
  getKey: (row: T) => string | number;
  columns: TableColumn<T>[];
  renderCard: (row: T) => ReactNode;
  onRowClick?: (row: T) => void;
}) {
  const wide = useIsWide();

  if (!wide) {
    return (
      <ul aria-label={label} className="divide-y divide-slate-100 border-t border-slate-100">
        {rows.map((row) => (
          <li key={getKey(row)} className="px-5 py-3.5">
            {renderCard(row)}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <TableFrame className="border-t border-slate-100">
      <table className="kb-table" aria-label={label}>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.id} scope="col" className={c.className}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={getKey(row)} className={onRowClick ? "cursor-pointer hover:bg-slate-50" : undefined} onClick={onRowClick ? () => onRowClick(row) : undefined}>
              {columns.map((c) => (
                <td key={c.id} className={c.className}>
                  {c.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </TableFrame>
  );
}

/** The shape of a list while it loads: a few rows of an avatar-less name, a line under it and a control. Announced once, not bar by bar. */
export function RowsSkeleton({ rows = 3, label }: { rows?: number; label: string }) {
  return (
    <div aria-busy="true" className="divide-y divide-slate-100 border-t border-slate-100">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4 px-5 py-4">
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-3.5 w-40 max-w-full" />
            <Skeleton className="h-3 w-64 max-w-full" />
          </div>
          <Skeleton className="hidden h-6 w-20 sm:block" />
        </div>
      ))}
    </div>
  );
}
