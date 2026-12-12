import "server-only";
import type { AppConfig } from "../config";

/** What the sign-in page shows for the demo account. */
export interface DemoCredentials {
  email: string;
  password: string;
}

/**
 * The demo credentials the sign-in page may display, or null.
 *
 * They come only from the server's environment (DEMO_USER_EMAIL / DEMO_USER_PASSWORD): nothing is built into the source, and there is no
 * default password. Both gates are needed: the demo account must exist (a password is set, which is what makes bootstrap create it) AND the
 * deployment must have asked to show it (DEMO_SHOW_CREDENTIALS=true). A production deployment that sets neither shows nothing and has no demo
 * account at all. The values are public by design (that is what a shared demo is), which is why the demo account lives in its own
 * workspace and is neither a Super Admin nor a member of any customer's workspace.
 */
export function demoCredentialsToShow(config: Pick<AppConfig, "DEMO_SHOW_CREDENTIALS" | "DEMO_USER_EMAIL" | "DEMO_USER_PASSWORD">): DemoCredentials | null {
  if (!config.DEMO_SHOW_CREDENTIALS || !config.DEMO_USER_PASSWORD) return null;
  return { email: config.DEMO_USER_EMAIL, password: config.DEMO_USER_PASSWORD };
}
