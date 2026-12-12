import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowDown,
  ArrowRight,
  BookOpenText,
  Bot,
  Cloud,
  Database,
  FileText,
  Globe,
  HardDrive,
  KeyRound,
  Layers,
  ListChecks,
  MessageSquareText,
  Quote,
  ShieldCheck,
  Upload,
  type LucideIcon,
} from "lucide-react";
import { LandingHeader } from "@/components/landing/LandingHeader";
import { ProductPreview } from "@/components/landing/ProductPreview";
import { Logo } from "@/components/Logo";
import { BRAND } from "@/lib/brand";
import { currentSession } from "@/server/auth/service";
import { demoCredentialsToShow } from "@/server/auth/demo";
import { getConfig } from "@/server/config";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: `${BRAND.name} — ${BRAND.category}`, description: BRAND.description };

// Public landing page. Every capability listed here exists in the product; availability of AI
// models and cloud sources still depends on the administrator's configuration.
//
// Built from the app's own tokens (the page colour, `.card`, `.btn*`, the brand tint), so it follows the light / dark switch like every
// other screen: no fixed colours, no gradients except the product picture's navy answer card, no drop shadows.

const FEATURES: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: FileText, title: "Document Knowledge", text: "Upload PDF, Word, Excel, PowerPoint, text, Markdown and CSV files. Content is extracted, chunked and indexed for search." },
  { icon: Globe, title: "Website Scraping", text: "Crawl a website up to three links deep on the same site. Re-syncs update changed pages and skip the rest." },
  { icon: MessageSquareText, title: "AI Chat", text: "Ask questions and get structured answers grounded in your content, in English, Hindi or Gujarati." },
  { icon: Bot, title: "Multiple AI Models", text: "Answer with OpenAI, Google Gemini or Anthropic Claude, chosen by your administrator." },
  { icon: Quote, title: "Source Citations", text: "Every answer shows the document and page, or the web page, that supports it." },
  { icon: Cloud, title: "Cloud Integrations", text: "Sync a Google Drive or OneDrive folder once your administrator has connected it." },
];

const STEPS: { n: string; icon: LucideIcon; title: string; text: string }[] = [
  { n: "01", icon: Upload, title: "Connect your knowledge", text: "Upload documents or connect a website, Google Drive or OneDrive." },
  { n: "02", icon: Layers, title: "AI processes your knowledge", text: "Content is extracted, chunked and indexed with embeddings." },
  { n: "03", icon: MessageSquareText, title: "Ask anything", text: "Get answers grounded in your knowledge base, with sources." },
];

const FLOW: { icon: LucideIcon; label: string }[] = [
  { icon: FileText, label: "Sources" },
  { icon: Database, label: "Knowledge Base" },
  { icon: Bot, label: "AI" },
  { icon: Quote, label: "Answer + Sources" },
];

const SOURCES: { icon: LucideIcon; name: string; text: string }[] = [
  { icon: FileText, name: "Documents", text: "PDF, DOCX, XLSX, PPTX, TXT, MD and CSV uploads." },
  { icon: Globe, name: "Websites", text: "Same-site crawling with duplicate detection." },
  { icon: HardDrive, name: "Google Drive", text: "Sync PDF, DOCX, TXT and MD files from a folder." },
  { icon: Cloud, name: "OneDrive", text: "Sync PDF, DOCX, TXT and MD files from a folder." },
];

const MODELS = [
  { name: "OpenAI", text: "GPT models through the OpenAI API." },
  { name: "Google Gemini", text: "Gemini models through the Google AI API." },
  { name: "Anthropic", text: "Claude models through the Anthropic API." },
];

const TRUST: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: ShieldCheck, title: "Grounded responses", text: "Answers use only retrieved content. If it isn't there, the assistant says so." },
  { icon: BookOpenText, title: "Source citations", text: "Each answer links back to the exact passages it used." },
  { icon: ListChecks, title: "Controlled knowledge access", text: "Choose which source each chat searches; features can be switched on or off." },
  { icon: KeyRound, title: "Secure API configuration", text: "AI provider keys stay in server settings and are never sent to the browser." },
];

/** The small tinted square behind an icon: the one accent the page uses (the brand tint, which the dark theme re-points). */
function IconTile({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
      <Icon className="h-[18px] w-[18px]" aria-hidden />
    </span>
  );
}

function Section({ id, eyebrow, title, text, children }: { id?: string; eyebrow: string; title: string; text?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-14 border-t border-slate-200 py-14 sm:py-16">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-semibold tracking-wide text-brand-700 uppercase">{eyebrow}</p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">{title}</h2>
          {text && <p className="mt-3 text-base text-slate-600">{text}</p>}
        </div>
        <div className="mt-10">{children}</div>
      </div>
    </section>
  );
}

export default async function LandingPage() {
  const signedIn = (await currentSession()) !== null;
  // Whether a demo account is on offer here. Only the yes/no is used: the sign-in page is the only place the details are shown.
  const demoAvailable = demoCredentialsToShow(getConfig()) !== null;
  const year = new Date().getFullYear();
  const primary = signedIn ? { href: "/app", label: "Open app" } : { href: "/login", label: demoAvailable ? "Try the AI Demo" : "Sign in" };

  return (
    <div id="top" className="landing min-h-dvh overflow-x-clip bg-slate-50 text-slate-900">
      <LandingHeader signedIn={signedIn} demoAvailable={demoAvailable} />

      <main>
        {/* Hero */}
        <section>
          <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 pt-12 pb-14 sm:px-6 lg:grid-cols-2 lg:gap-14 lg:pt-16 lg:pb-20">
            <div className="motion-safe:animate-[fade-up_0.5s_ease-out_both]">
              <p className="inline-flex items-center rounded-full border border-brand-100 bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">{BRAND.category}</p>
              <h1 className="mt-4 text-4xl leading-[1.1] font-semibold tracking-tight text-slate-900 sm:text-5xl">
                Your knowledge.
                <br />
                <span className="text-brand-700">One intelligent assistant.</span>
              </h1>
              <p className="mt-4 max-w-xl text-lg leading-relaxed text-slate-600">Connect your documents, websites, and cloud files. Ask questions and get grounded answers with sources.</p>
              <div className="mt-7 flex flex-col gap-3 sm:flex-row">
                <Link href={primary.href} className="btn btn-dark justify-center px-5 py-2.5 text-[15px]">
                  {primary.label} <ArrowRight className="h-4 w-4" aria-hidden />
                </Link>
                <a href="#features" className="btn btn-outline justify-center px-5 py-2.5 text-[15px]">
                  Explore Features
                </a>
              </div>
              {!signedIn && demoAvailable && <p className="mt-4 text-sm text-slate-500">Demo account included — no setup needed.</p>}
            </div>
            <div className="mx-auto w-full max-w-xl lg:max-w-none motion-safe:animate-[fade-up_0.6s_0.08s_ease-out_both]">
              <ProductPreview />
            </div>
          </div>
        </section>

        {/* Features */}
        <Section id="features" eyebrow="Features" title="Everything you need to build an AI knowledge assistant">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <article key={f.title} className="card p-5">
                <IconTile icon={f.icon} />
                <h3 className="mt-4 text-[15px] font-semibold text-slate-900">{f.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{f.text}</p>
              </article>
            ))}
          </div>
        </Section>

        {/* How it works */}
        <Section id="how-it-works" eyebrow="How it works" title="From files to answers in three steps">
          <ol className="grid gap-4 md:grid-cols-3">
            {STEPS.map((s) => (
              <li key={s.n} className="card p-5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-brand-700 tabular-nums">{s.n}</span>
                  <IconTile icon={s.icon} />
                </div>
                <h3 className="mt-3 text-[15px] font-semibold text-slate-900">{s.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{s.text}</p>
              </li>
            ))}
          </ol>
          <ol aria-label="How content becomes an answer" className="mx-auto mt-6 flex max-w-3xl flex-col items-center gap-2 rounded-xl border border-slate-200 bg-white p-4 text-sm font-medium text-slate-700 md:flex-row md:justify-between">
            {FLOW.map((step, i) => (
              <li key={step.label} className="flex flex-col items-center gap-2 md:flex-row">
                <span className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5">
                  <step.icon className="h-4 w-4 text-brand-700" aria-hidden /> {step.label}
                </span>
                {i < FLOW.length - 1 && (
                  <>
                    <ArrowDown className="h-4 w-4 text-slate-400 md:hidden" aria-hidden />
                    <ArrowRight className="hidden h-4 w-4 text-slate-400 md:ml-2 md:block" aria-hidden />
                  </>
                )}
              </li>
            ))}
          </ol>
        </Section>

        {/* Sources */}
        <Section id="sources" eyebrow="Sources" title="Bring knowledge from where it lives" text="Every source feeds the same knowledge base, so one chat can search all of it — or just the source you pick.">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {SOURCES.map((s) => (
              <article key={s.name} className="card p-5">
                <IconTile icon={s.icon} />
                <h3 className="mt-3 text-[15px] font-semibold text-slate-900">{s.name}</h3>
                <p className="mt-1 text-sm text-slate-600">{s.text}</p>
              </article>
            ))}
          </div>
        </Section>

        {/* AI models */}
        <Section id="ai-models" eyebrow="AI Models" title="Use the AI model that works for you.">
          <div className="mx-auto grid max-w-4xl gap-4 sm:grid-cols-3">
            {MODELS.map((m) => (
              <article key={m.name} className="card p-5">
                <IconTile icon={Bot} />
                <h3 className="mt-3 text-[15px] font-semibold text-slate-900">{m.name}</h3>
                <p className="mt-1 text-sm text-slate-600">{m.text}</p>
              </article>
            ))}
          </div>
          <p className="mx-auto mt-5 max-w-2xl text-center text-sm text-slate-500">
            Which models are available depends on the API keys and model settings your administrator configures. Keys stay on the server.
          </p>
        </Section>

        {/* Trust */}
        <Section eyebrow="Trust" title="Answers you can check">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {TRUST.map((t) => (
              <article key={t.title} className="card p-5">
                <IconTile icon={t.icon} />
                <h3 className="mt-3 text-[15px] font-semibold text-slate-900">{t.title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-slate-600">{t.text}</p>
              </article>
            ))}
          </div>
        </Section>

        {/* Final call to action: the same single action as the top of the page */}
        <section className="border-t border-slate-200 px-4 py-14 sm:px-6 sm:py-16">
          <div className="mx-auto max-w-4xl rounded-xl border border-brand-100 bg-brand-50 px-6 py-10 text-center sm:px-12">
            <h2 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">Ready to explore your knowledge with AI?</h2>
            <p className="mx-auto mt-3 max-w-xl text-slate-600">
              {signedIn
                ? "Open the real product: documents, website sources, chat and citations."
                : demoAvailable
                  ? "Sign in with the demo account and try the real product: documents, website sources, chat and citations."
                  : "Sign in and try the real product: documents, website sources, chat and citations."}
            </p>
            <Link href={primary.href} className="btn btn-dark mt-6 px-5 py-2.5 text-[15px]">
              {primary.label} <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-8 sm:flex-row sm:items-start sm:justify-between sm:px-6">
          <div>
            <Logo />
            <p className="mt-2 text-sm text-slate-500">{BRAND.tagline}</p>
          </div>
          <nav aria-label="Footer" className="flex gap-6 text-sm text-slate-600">
            <a href="#top" className="hover:text-slate-900">Product</a>
            <a href="#features" className="hover:text-slate-900">Features</a>
            <Link href="/login" className="hover:text-slate-900">Login</Link>
          </nav>
        </div>
        <p className="border-t border-slate-100 py-4 text-center text-xs text-slate-500">
          © {year} {BRAND.name}. All rights reserved.
        </p>
      </footer>
    </div>
  );
}
