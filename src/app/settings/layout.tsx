import { AdminShell } from "@/components/admin/AdminShell";
import { SettingsTabs } from "@/components/settings/SettingsTabs";
import { PageHeader } from "@/components/ui";

// Settings are not feature-managed: always reachable, so features can always be turned back on.
// The title and the tab row live here, once, so moving between the tabs changes only the content below them.
export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <AdminShell>
      <PageHeader title="Settings" subtitle="Your workspace, its people and modules, and the security of your own account" />
      <SettingsTabs />
      {children}
    </AdminShell>
  );
}
