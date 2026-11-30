import Image from "next/image";
import { BRAND } from "@/lib/brand";

export const APP_NAME = BRAND.name;

// The official Kedonix wordmark, extracted from the supplied logo without redrawing (scripts/brand-assets.mjs).
// "ink" (the logo's own deep blue) is for light surfaces, "white" for dark or blue ones. Native size 732 × 146.
const WORDMARK = { ink: "/brand/kedonix-wordmark-ink.png", white: "/brand/kedonix-wordmark-white.png" } as const;

export function Logo({ compact = false, tone = "ink" }: { compact?: boolean; tone?: keyof typeof WORDMARK }) {
  if (compact) {
    return <Image src="/brand/kedonix-mark.png" alt={APP_NAME} width={32} height={32} className="h-8 w-8 rounded-lg shadow-sm" unoptimized priority />;
  }
  return (
    <Image
      src={WORDMARK[tone]}
      alt={APP_NAME}
      width={732}
      height={146}
      // The height sets the size; the width follows the wordmark's own proportions.
      className="h-6 w-auto select-none sm:h-7"
      draggable={false}
      unoptimized
      priority
    />
  );
}
