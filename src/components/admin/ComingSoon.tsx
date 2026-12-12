"use client";

import Link from "next/link";
import { notFound } from "next/navigation";
import { Check, Clock } from "lucide-react";
import { Badge, PageHeader, SectionCard } from "../ui";
import { ADMIN_SECTIONS } from "./nav";

/** Placeholder page for a section that appears in the navigation but is not built yet: what it is for, what is planned, nothing active. */
export function ComingSoon({ slug }: { slug: string }) {
  const section = ADMIN_SECTIONS.find((s) => s.slug === slug && s.status === "soon");
  if (!section) notFound();

  return (
    <>
      <PageHeader title={section.label} subtitle={section.subtitle} />

      <div className="max-w-2xl">
        <SectionCard>
          <div className="flex items-start gap-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
              <Clock className="h-5 w-5" aria-hidden />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[15px] font-semibold text-slate-900">{section.label} isn&apos;t available yet</h2>
                <Badge tone="blue">Coming soon</Badge>
              </div>
              <p className="mt-1 text-sm text-slate-500">
                This section is part of the roadmap and is shown here so the navigation matches the full product. Nothing on this page is active.
              </p>
            </div>
          </div>

          {section.planned && (
            <div className="mt-5 border-t border-slate-100 pt-4">
              <h3 className="text-sm font-medium text-slate-900">Planned</h3>
              <ul className="mt-2.5 space-y-2">
                {section.planned.map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-sm text-slate-600">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-6 flex flex-wrap gap-2">
            <Link href="/admin/documents" className="btn btn-dark">
              Manage Documents
            </Link>
            <Link href="/admin" className="btn btn-outline">
              Go to Dashboard
            </Link>
          </div>
        </SectionCard>
      </div>
    </>
  );
}
