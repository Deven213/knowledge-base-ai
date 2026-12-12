"use client";

import type { ReactNode } from "react";
import { AlertTriangle, CircleAlert, CircleCheck, Info, MessageSquareQuote, OctagonAlert, type LucideIcon } from "lucide-react";
import type { AIResponseSection, CalloutType } from "@/lib/ai-response";
import type { AnswerUIText } from "@/lib/languages";
import type { RenderText } from "./render-text";

// The coloured boxes of the reference pages. Severity is never carried by colour alone: every box has its own icon and a
// text label in the answer's language.
//   quote      orange box, serif italic ("what to say")        important  amber box
//   ok         green box (what is normal or expected)          warning    red box
//   info       quiet grey card                                 critical   red box with a strong edge (urgent red flags)

interface BoxStyle {
  icon: LucideIcon;
  box: string;
  label: string;
}

export const BOX_STYLES: Record<Exclude<CalloutType, "quote">, BoxStyle> = {
  info: { icon: Info, box: "border-ans-line bg-ans-page", label: "text-ans-orange-ink" },
  ok: { icon: CircleCheck, box: "border-ans-ok/30 bg-ans-ok-lt", label: "text-ans-ok-ink" },
  important: { icon: CircleAlert, box: "border-ans-amber/35 bg-ans-amber-lt", label: "text-ans-amber-ink" },
  warning: { icon: AlertTriangle, box: "border-ans-danger/35 bg-ans-danger-lt", label: "text-ans-danger-ink" },
  critical: { icon: OctagonAlert, box: "border-ans-danger/60 border-l-4 bg-ans-danger-lt", label: "text-ans-danger-ink" },
};

/** A short labelled box: icon, label, content. `role` is "alert" only for something that must interrupt (never used for notes). */
export function LabelledBox({ type, label, children, role = "note" }: { type: Exclude<CalloutType, "quote">; label: string; children: ReactNode; role?: "note" | "alert" }) {
  const s = BOX_STYLES[type];
  const Icon = s.icon;
  return (
    <div className={`rounded-lg border px-[13px] py-[11px] ${s.box}`} role={role} aria-label={label}>
      <p className={`mb-1 flex items-center gap-1.5 text-[0.78rem] font-bold ${s.label}`}>
        <Icon className="h-4 w-4 shrink-0" aria-hidden /> {label}
      </p>
      <div className="space-y-1.5 text-[0.88rem] leading-relaxed text-ans-ink">{children}</div>
    </div>
  );
}

/** Recommended wording ("What to say"): the orange, serif-italic box of the reference pages. */
export function QuoteBox({ label, children }: { label: string; children: ReactNode }) {
  return (
    <figure className="rounded-r-lg border-l-[3px] border-ans-orange bg-ans-orange-lt px-3.5 py-2.5">
      <figcaption className="mb-1 flex items-center gap-1.5 text-[0.78rem] font-bold text-ans-orange-ink">
        <MessageSquareQuote className="h-4 w-4 shrink-0" aria-hidden /> {label}
      </figcaption>
      <blockquote className="kb-quote text-[0.95rem] leading-relaxed text-ans-ink">“{children}”</blockquote>
    </figure>
  );
}

/** A section's callout, in the right box; its label is the model's (e.g. "What to say") or the default in the answer's language. */
export function ResponseCallout({ callout, ui, render, renderQuote }: { callout: NonNullable<AIResponseSection["callout"]>; ui: AnswerUIText; render: RenderText; renderQuote: RenderText }) {
  const label = callout.label || ui.callouts[callout.type];
  if (callout.type === "quote") return <QuoteBox label={label}>{renderQuote(callout.text)}</QuoteBox>;
  return (
    <LabelledBox type={callout.type} label={label}>
      <p>{render(callout.text)}</p>
    </LabelledBox>
  );
}
