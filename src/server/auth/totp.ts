import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// Time-based one-time passwords (RFC 6238 over RFC 4226): the six digits an authenticator app (Google Authenticator,
// Microsoft Authenticator, Authy, 1Password, …) shows. HMAC-SHA1, 30-second steps, six digits: the combination every
// authenticator app supports. Built on Node's crypto, so there is no extra dependency to keep patched.

export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_DIGITS = 6;
/** How many 30-second steps either side of "now" are accepted, to forgive a phone clock that is a little off. */
export const TOTP_WINDOW_STEPS = 1;
const SECRET_BYTES = 20; // 160 bits, the size RFC 4226 recommends

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

/** Decodes RFC 4648 base32 (case and spaces ignored, padding optional). Throws on any other character. */
export function base32Decode(text: string): Buffer {
  const clean = text.replace(/[\s=-]/g, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const index = BASE32.indexOf(ch);
    if (index < 0) throw new Error("Not a base32 string.");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** A fresh random secret (raw bytes). */
export function generateTotpSecret(): Buffer {
  return randomBytes(SECRET_BYTES);
}

/** The code for one 30-second step (RFC 4226 dynamic truncation). */
export function totpForStep(secret: Buffer, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", secret).update(counter).digest();
  const offset = mac[mac.length - 1]! & 0x0f;
  const binary = ((mac[offset]! & 0x7f) << 24) | (mac[offset + 1]! << 16) | (mac[offset + 2]! << 8) | mac[offset + 3]!;
  return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, "0");
}

export const stepAt = (nowMs: number): number => Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS);

/** What a person types: six digits, with any spaces or dashes an app displays removed. Null when it can't be a code. */
export function normalizeTotpInput(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const digits = input.replace(/[\s-]/g, "");
  return new RegExp(`^\\d{${TOTP_DIGITS}}$`).test(digits) ? digits : null;
}

/**
 * The 30-second step whose code matches, or null. Only steps NEWER than `lastUsedStep` count, so a code that was already
 * accepted (or an older one) can never be used a second time, even inside its validity window. Every candidate is compared
 * in constant time and all of them are always compared, so timing says nothing about how close a guess was.
 */
export function verifyTotp(secret: Buffer, input: unknown, nowMs: number, lastUsedStep = 0): number | null {
  const code = normalizeTotpInput(input);
  if (!code) return null;
  const given = Buffer.from(code);
  const center = stepAt(nowMs);
  let matched: number | null = null;
  for (let step = center - TOTP_WINDOW_STEPS; step <= center + TOTP_WINDOW_STEPS; step++) {
    const equal = timingSafeEqual(given, Buffer.from(totpForStep(secret, step)));
    if (equal && step > lastUsedStep && (matched === null || step > matched)) matched = step;
  }
  return matched;
}

/** The otpauth:// address that authenticator apps read (what a QR code would contain). */
export function otpauthUri(options: { secret: Buffer; account: string; issuer: string }): string {
  const label = `${encodeURIComponent(options.issuer)}:${encodeURIComponent(options.account)}`;
  const query = new URLSearchParams({ secret: base32Encode(options.secret), issuer: options.issuer, algorithm: "SHA1", digits: String(TOTP_DIGITS), period: String(TOTP_PERIOD_SECONDS) });
  return `otpauth://totp/${label}?${query.toString()}`;
}
