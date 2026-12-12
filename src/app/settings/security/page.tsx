import { SecuritySettings } from "@/components/settings/SecuritySettings";

/** The signed-in person's own security: two-step verification and their password. Open to every role (it only ever touches their own account). */
export default function SecuritySettingsPage() {
  return <SecuritySettings />;
}
