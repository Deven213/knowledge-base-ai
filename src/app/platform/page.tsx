"use client";

import { PlatformConsole } from "@/components/platform/PlatformConsole";
import { PageHeader } from "@/components/ui";

export default function PlatformPage() {
  return (
    <>
      <PageHeader title="Customers" subtitle="Customer workspaces, their administrators and the audit trail" />
      <PlatformConsole />
    </>
  );
}
