"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { MoreVertical, X, type LucideIcon } from "lucide-react";
import { BackButton } from "./BackButton";

/**
 * The title of a page: the title, one line saying what it is for, and the page's main action. No icon tile (the sidebar already shows
 * where you are). `icon` and `iconClassName` are still accepted so existing pages keep compiling, but nothing is drawn for them.
 */
export function PageHeader({
  title,
  subtitle,
  actions,
  back = false,
}: {
  icon?: LucideIcon;
  title: string;
  subtitle: string;
  actions?: ReactNode;
  /** Shows a Back button above the title; a string makes Back always go to that page. Only for a page that has a real parent. */
  back?: boolean | string;
  iconClassName?: string;
}) {
  return (
    <>
      {back && <BackButton href={typeof back === "string" ? back : undefined} className="-mt-2 mb-2 -ml-2" />}
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
          <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>
        </div>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>
    </>
  );
}

const BADGE_TONES = {
  green: "bg-emerald-50 text-emerald-700 ring-emerald-600/15",
  red: "bg-red-50 text-red-700 ring-red-600/15",
  amber: "bg-amber-50 text-amber-700 ring-amber-600/15",
  blue: "bg-blue-50 text-blue-700 ring-blue-600/15",
  slate: "bg-slate-100 text-slate-600 ring-slate-500/15",
} as const;

export function Badge({ tone = "slate", children }: { tone?: keyof typeof BADGE_TONES; children: ReactNode }) {
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset ${BADGE_TONES[tone]}`}>
      {children}
    </span>
  );
}

export function Spinner({ className = "h-4 w-4" }: { className?: string }) {
  return <span className={`inline-block animate-spin rounded-full border-2 border-current border-t-transparent ${className}`} />;
}

export function Alert({ tone = "red", children }: { tone?: "red" | "amber" | "green"; children: ReactNode }) {
  const tones = {
    red: "border-red-200 bg-red-50 text-red-700",
    amber: "border-amber-200 bg-amber-50 text-amber-800",
    green: "border-emerald-200 bg-emerald-50 text-emerald-800",
  };
  return (
    <div role={tone === "red" ? "alert" : "status"} className={`rounded-lg border px-3.5 py-2.5 text-sm ${tones[tone]}`}>
      {children}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
        <Icon className="h-6 w-6" />
      </div>
      <p className="font-medium text-slate-800">{title}</p>
      {children && <div className="mt-1 max-w-sm text-sm text-slate-500">{children}</div>}
    </div>
  );
}

/**
 * A grouped block of a page: a title, an optional line saying what it is, optional actions on the right, then the content.
 * Use it instead of a hand-made `card` with its own heading, so every page's sections look and space the same.
 * `flush` removes the padding around the content (for a table or a list that runs edge to edge).
 */
export function SectionCard({
  title,
  description,
  actions,
  flush = false,
  className = "",
  children,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  flush?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 pt-4 pb-3">
          <div className="min-w-0">
            {title && <h2 className="text-[15px] font-semibold text-slate-900">{title}</h2>}
            {description && <p className="mt-0.5 text-sm text-slate-500">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={flush ? "" : `px-5 pb-5 ${title || actions ? "" : "pt-5"}`}>{children}</div>
    </section>
  );
}

const STAT_TONES = {
  default: "text-slate-900",
  good: "text-emerald-700",
  warn: "text-amber-700",
  bad: "text-red-700",
} as const;

/**
 * One number and what it counts. The number is large; the label above it is quiet; a hint below says what it means.
 * With `href` the whole tile is a link (for a number that is a doorway: "3 failed" opens the failed documents).
 * The tone colours the number only when it needs attention (warn, bad) or is good news; a plain count stays neutral.
 */
export function StatTile({
  label,
  value,
  hint,
  tone = "default",
  icon: Icon,
  href,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: keyof typeof STAT_TONES;
  icon?: LucideIcon;
  href?: string;
}) {
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] font-medium text-slate-500">{label}</p>
        {Icon && <Icon className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />}
      </div>
      <p className={`mt-1.5 text-2xl leading-none font-semibold tracking-tight tabular-nums ${STAT_TONES[tone]}`}>{value}</p>
      {hint && <p className="mt-2 text-xs text-slate-500">{hint}</p>}
    </>
  );
  const base = "card block p-4";
  return href ? (
    <Link href={href} className={`${base} transition-colors hover:border-slate-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500`}>
      {body}
    </Link>
  ) : (
    <div className={base}>{body}</div>
  );
}

/** A thin bar showing how far along something is (0–100). Announced to screen readers as a progress bar with the given label. */
export function ProgressBar({ value, label, tone = "brand", className = "" }: { value: number; label: string; tone?: "brand" | "good" | "bad"; className?: string }) {
  const pct = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  const fill = { brand: "bg-brand-600", good: "bg-emerald-600", bad: "bg-red-600" }[tone];
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} className={`h-1.5 w-full overflow-hidden rounded-full bg-slate-200 ${className}`}>
      <div className={`h-full rounded-full transition-[width] duration-300 ${fill}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

/** A grey bar the shape of what is loading (see .skeleton). Decorative: screen readers skip it, so the page names what it is waiting for. */
export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`skeleton ${className}`} />;
}

/** A short message that appears at the bottom of the screen after an action (saved, removed, failed) and is read out by assistive technology. */
export function Toast({ tone = "ok", children }: { tone?: "ok" | "error"; children: ReactNode }) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`fixed right-4 bottom-4 left-4 z-50 mx-auto flex max-w-sm items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium text-white shadow-lg sm:right-6 sm:bottom-6 sm:left-auto sm:mx-0 ${
        tone === "error" ? "bg-red-600" : "bg-slate-800"
      }`}
    >
      {children}
    </div>
  );
}

/**
 * A form field: the label, the control, a hint under it, and the error. The label is tied to the control, and the hint and error
 * are announced with it, so every form in the app behaves the same for keyboard and screen-reader users. `children` receives the
 * props to spread on the control: `{(p) => <input className="input" {...p} />}`.
 */
export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  children: (props: { id: string; "aria-describedby"?: string; "aria-invalid"?: true }) => ReactNode;
}) {
  const id = useId();
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined;
  return (
    <div>
      <label htmlFor={id} className="label">
        {label}
      </label>
      {children({ id, "aria-describedby": describedBy, ...(error ? { "aria-invalid": true as const } : {}) })}
      {hint && (
        <p id={`${id}-hint`} className="mt-1.5 text-xs text-slate-500">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * A table that never makes the page scroll sideways: it scrolls inside its own frame on a narrow screen. Put a `<table className="kb-table">`
 * in it. For a list that must read as cards on a phone, render both (`hidden md:block` for this, `md:hidden` for the cards).
 */
export function TableFrame({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`overflow-x-auto ${className}`}>{children}</div>;
}

// While any dialog is open the page behind it must not scroll. Several can be open at once (a confirmation over another dialog), so the
// lock is counted: the page is released only when the last one closes, and goes back exactly as it was.
let pageScrollLocks = 0;
let releasePageScroll: (() => void) | null = null;

function lockPageScroll() {
  if (pageScrollLocks++ > 0) return;
  const html = document.documentElement;
  const body = document.body;
  const before = { overflow: html.style.overflow, paddingRight: body.style.paddingRight };
  // Hiding the scrollbar widens the page; pad by the same amount so nothing behind the dialog shifts sideways.
  const scrollbar = window.innerWidth - html.clientWidth;
  html.style.overflow = "hidden";
  if (scrollbar > 0) body.style.paddingRight = `${scrollbar}px`;
  releasePageScroll = () => {
    html.style.overflow = before.overflow;
    body.style.paddingRight = before.paddingRight;
  };
}

function unlockPageScroll() {
  if (--pageScrollLocks > 0) return;
  pageScrollLocks = 0;
  releasePageScroll?.();
  releasePageScroll = null;
}

/** The dialogs currently open, oldest first: only the newest one pulls keyboard focus back, so two open at once do not fight over it. */
const openDialogs: symbol[] = [];

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * A dialog that always fits the screen. It is never taller than the visible area (see .modal-panel): the header and the action
 * buttons stay in view and the content between them scrolls by itself, so nothing is ever cut off or out of reach, on a small laptop,
 * a phone held either way, or a browser zoomed in. Short dialogs look exactly as before.
 *
 * Also: the page behind does not scroll; keyboard focus moves into the dialog, stays there while it is open and returns to what had it
 * when it closes; and the dialog is named by its visible title for screen readers.
 */
export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
  size = "default",
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  /** "wide" (560px) is for dialogs with a lot to read; the default is 512px. Both shrink to fit a phone. */
  size?: "default" | "wide";
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    lockPageScroll();
    return unlockPageScroll;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const me = Symbol("dialog");
    openDialogs.push(me);
    const panel = panelRef.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Start inside the dialog, unless a control in it already asked for focus (autoFocus).
    if (panel && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
    // Tabbing, a click or a screen reader can still move focus out to the page behind: bring it back.
    const pullBack = (e: FocusEvent) => {
      if (openDialogs.at(-1) !== me || !panel || panel.contains(e.target as Node)) return;
      (panel.querySelector<HTMLElement>(FOCUSABLE) ?? panel).focus({ preventScroll: true });
    };
    document.addEventListener("focusin", pullBack);
    return () => {
      document.removeEventListener("focusin", pullBack);
      openDialogs.splice(openDialogs.indexOf(me), 1);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open]);

  if (!open) return null;

  /** Tab at the last control goes to the first, and Shift+Tab at the first goes to the last, so focus cycles inside the dialog. */
  function keepTabInside(e: ReactKeyboardEvent<HTMLDivElement>) {
    const panel = panelRef.current;
    if (e.key !== "Tab" || !panel) return;
    const controls = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (!first || !last) {
      e.preventDefault();
      panel.focus();
    } else if (e.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onMouseDown={onClose}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`card modal-panel flex w-full flex-col overflow-hidden shadow-xl focus:outline-none ${size === "wide" ? "max-w-[560px]" : "max-w-lg"}`}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={keepTabInside}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <h2 id={titleId} className="min-w-0 text-lg font-semibold">
            {title}
          </h2>
          <button type="button" onClick={onClose} className="btn btn-ghost shrink-0 p-1.5" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
        {footer && <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export interface MenuItem {
  label: string;
  icon?: LucideIcon;
  danger?: boolean;
  onSelect: () => void;
}

/** Kebab (⋮) menu, as used on list rows. */
export function RowMenu({ items, label }: { items: MenuItem[]; label: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="btn btn-ghost p-1.5"
      >
        <MoreVertical className="h-4 w-4" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-20 mt-1 min-w-40 rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
          {items.map(({ label: itemLabel, icon: Icon, danger, onSelect }) => (
            <button
              key={itemLabel}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onSelect();
              }}
              className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-slate-50 ${danger ? "text-red-600" : "text-slate-700"}`}
            >
              {Icon && <Icon className="h-4 w-4" />}
              {itemLabel}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatDate(iso: string, withTime = false): string {
  const d = new Date(iso);
  return withTime
    ? d.toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

/** Accessible on/off toggle (role="switch"). */
export function Switch({
  checked,
  disabled,
  busy,
  label,
  onChange,
}: {
  checked: boolean;
  disabled: boolean;
  busy: boolean;
  label: string;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled || busy}
      onClick={onChange}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed ${
        checked ? "bg-brand-600" : "bg-slate-300"
      } ${disabled ? "opacity-50" : ""}`}
    >
      <span
        className={`inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#fff] shadow transition-transform ${
          checked ? "translate-x-5.5" : "translate-x-0.5"
        }`}
      >
        {busy && <Spinner className="h-3 w-3 text-slate-400" />}
      </span>
    </button>
  );
}
