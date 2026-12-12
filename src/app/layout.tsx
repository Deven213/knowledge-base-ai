import type { Metadata } from "next";
import { IBM_Plex_Sans, IBM_Plex_Serif, Inter, Noto_Sans_Devanagari, Noto_Sans_Gujarati, Noto_Serif_Devanagari, Noto_Serif_Gujarati } from "next/font/google";
import { NavigationTracker } from "@/components/BackButton";
import { FeatureProvider } from "@/components/features/FeatureProvider";
import { BRAND } from "@/lib/brand";
import { THEME_INIT_SCRIPT } from "@/lib/theme";
import { getFeatureAvailability } from "@/server/features/service";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

// The AI answer page uses the fonts of the approved reference pages. Only the Latin text font is preloaded: the Hindi and
// Gujarati fonts (and the serif used for quotes) are fetched by the browser when a page actually shows that text.
const plexSans = IBM_Plex_Sans({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-plex-sans", display: "swap" });
const plexSerif = IBM_Plex_Serif({ subsets: ["latin"], weight: ["400"], style: ["normal", "italic"], variable: "--font-plex-serif", display: "swap", preload: false });
const notoSansDeva = Noto_Sans_Devanagari({ subsets: ["devanagari"], variable: "--font-noto-sans-deva", display: "swap", preload: false });
const notoSerifDeva = Noto_Serif_Devanagari({ subsets: ["devanagari"], variable: "--font-noto-serif-deva", display: "swap", preload: false });
const notoSansGuj = Noto_Sans_Gujarati({ subsets: ["gujarati"], variable: "--font-noto-sans-guj", display: "swap", preload: false });
const notoSerifGuj = Noto_Serif_Gujarati({ subsets: ["gujarati"], variable: "--font-noto-serif-guj", display: "swap", preload: false });
const fontVariables = [inter, plexSans, plexSerif, notoSansDeva, notoSerifDeva, notoSansGuj, notoSerifGuj].map((f) => f.variable).join(" ");

export const metadata: Metadata = {
  title: BRAND.name,
  description: BRAND.description,
};

// Feature flags are read per request, so every page reflects the current settings.
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning: the script below sets data-theme on <html> before React runs, so that attribute is not in the server HTML.
    <html lang="en" className={fontVariables} suppressHydrationWarning>
      <head>
        {/* Applies the saved or device theme before the first paint (no flash of the wrong colours). */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      {/* kb-themed: the dark scheme re-points the app's neutral colour scale on this element (see globals.css), so every screen follows the theme switch. */}
      <body className={`kb-themed ${inter.className}`}>
        <FeatureProvider availability={getFeatureAvailability()}>
          <NavigationTracker />
          {children}
        </FeatureProvider>
      </body>
    </html>
  );
}
