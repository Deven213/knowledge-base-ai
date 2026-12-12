import { Eye, EyeOff } from "lucide-react";

/** The show / hide button that sits inside the right edge of a password input (the input needs `pr-11`). 40 px wide, so it is easy to hit on a phone. */
export function EyeToggle({ shown, onToggle, showLabel = "Show password", hideLabel = "Hide password" }: { shown: boolean; onToggle: () => void; showLabel?: string; hideLabel?: string }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={shown ? hideLabel : showLabel}
      className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-lg text-slate-500 hover:text-slate-800 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-500"
    >
      {shown ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
    </button>
  );
}
