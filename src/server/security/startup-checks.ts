import "server-only";
import type { AppConfig } from "../config";

/**
 * Settings that weaken the server's own protections, found at startup and written to the log (one line each, never a value).
 * They are warnings, not errors, on purpose: refusing to start would take a live site down over a setting, and the person
 * reading the log is the one who can fix it. Nothing here prints a secret, a key or an address.
 */
export function securityWarnings(
  config: Pick<AppConfig, "APP_BASE_URL" | "DEMO_USER_PASSWORD" | "DEMO_SHOW_CREDENTIALS" | "TRUSTED_PROXY_HOPS" | "MFA_ENCRYPTION_KEY" | "RATE_LIMITS_DISABLED">,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): string[] {
  const warnings: string[] = [];
  const production = nodeEnv === "production";
  if (production && !config.APP_BASE_URL.startsWith("https://")) {
    warnings.push("APP_BASE_URL is not an https:// address. Sign-in cookies are still marked Secure on any real host, but links and the Drive/OneDrive redirect address are built from it, so set it to the public https address.");
  }
  if (production && config.DEMO_USER_PASSWORD && config.DEMO_SHOW_CREDENTIALS) {
    warnings.push("The public demo sign-in is switched on (DEMO_USER_PASSWORD and DEMO_SHOW_CREDENTIALS). Anyone can get an owner session in the shared demo workspace and use the AI endpoints. Turn it off for a real deployment.");
  }
  if (production && config.TRUSTED_PROXY_HOPS === 0) {
    warnings.push("TRUSTED_PROXY_HOPS is 0, so sign-in attempts are limited per account only, not per client address. If the app sits behind a reverse proxy or load balancer, set it to the number of proxies in front.");
  }
  if (!config.MFA_ENCRYPTION_KEY) {
    warnings.push("MFA_ENCRYPTION_KEY is not set, so nobody can turn on two-step verification. Set a 32-byte base64 key (see .env.example).");
  }
  if (config.RATE_LIMITS_DISABLED) {
    warnings.push("RATE_LIMITS_DISABLED is on: the limits on AI answers, speech, uploads and consultation processing are off.");
  }
  return warnings;
}
