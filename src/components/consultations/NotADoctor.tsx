"use client";

import { Stethoscope } from "lucide-react";
import { EmptyState, PageHeader, SectionCard } from "@/components/ui";

/** Shown instead of the consultation pages to anyone who isn't a doctor. A client component, so the icon can be passed to EmptyState from here (a server page can't hand a component to one). */
export function NotADoctor() {
  return (
    <>
      <PageHeader title="Consultations" subtitle="Record a visit, review the AI's draft of the clinical note, and approve it" />
      <SectionCard flush>
        <EmptyState icon={Stethoscope} title="Consultations are for doctors">
          Only a person with the Doctor role can record and review consultations. An administrator can give you that role in Settings, Team.
        </EmptyState>
      </SectionCard>
    </>
  );
}
