import { formatDate } from "@/components/ui";

/** "just now", "5 min ago", "3 h ago", "yesterday", "4 days ago"; older than a fortnight it is the date. `now` is a parameter so it can be tested. */
export function relativeTime(iso: string, now: number = Date.now()): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "";
  const seconds = Math.round((now - then) / 1000);
  if (seconds < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return "yesterday";
  if (days <= 14) return `${days} days ago`;
  return formatDate(iso);
}

/** A count with thousands separators (9,507), for the big numbers. */
export const count = (n: number): string => n.toLocaleString();
