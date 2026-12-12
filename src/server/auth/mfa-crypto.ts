import "server-only";
import { createHmac, hkdfSync, randomInt } from "node:crypto";
import { getConfig } from "../config";
import { Vault } from "../security/vault";

// Protects the two secrets two-step verification keeps:
//  - each person's authenticator secret is SEALED (AES-256-GCM, bound to that person's id, so a sealed value copied to
//    another account is useless there) and is only ever opened for the instant a code is checked;
//  - recovery codes are stored as keyed hashes (HMAC-SHA256), never in a form that shows the code. A stolen copy of the
//    database alone therefore can't be used to guess codes offline: the key is on the server, not in the database.
// Both come from MFA_ENCRYPTION_KEY. Neither error message ever includes a secret, a code or key material.

export class MfaNotConfiguredError extends Error {
  constructor() {
    super("Two-step verification isn't available on this server yet. The administrator needs to set MFA_ENCRYPTION_KEY first.");
    this.name = "MfaNotConfiguredError";
  }
}

export class MfaCryptoError extends Error {
  constructor() {
    super("The stored two-step verification secret could not be opened. The key may have changed since it was set up.");
    this.name = "MfaCryptoError";
  }
}

/** No 0/O/1/I/L: a person may have to read a code off a printout and type it. 31 symbols, drawn without bias (randomInt). */
const RECOVERY_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const RECOVERY_LENGTH = 12; // 12 x log2(31) = about 59 bits

/** "ABCD-EFGH-JKMN": what is shown to the person, once. */
export function generateRecoveryCode(): string {
  let raw = "";
  for (let i = 0; i < RECOVERY_LENGTH; i++) raw += RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)];
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8)}`;
}

/** What a person types, reduced to the code's characters; null when it can't be a recovery code. */
export function normalizeRecoveryCode(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const raw = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return raw.length === RECOVERY_LENGTH && [...raw].every((c) => RECOVERY_ALPHABET.includes(c)) ? raw : null;
}

export class MfaCrypto {
  private readonly vault: Vault;
  private readonly recoveryKey: Buffer;

  constructor(base64Key: string) {
    this.vault = new Vault(base64Key); // throws when the key is not 32 bytes
    this.recoveryKey = Buffer.from(hkdfSync("sha256", Buffer.from(base64Key, "base64"), Buffer.alloc(0), "knowledge-base/mfa/recovery-code/v1", 32));
  }

  sealSecret(secret: Buffer, userId: string): Buffer {
    return this.vault.seal(secret, `mfa:secret:v1:${userId}`);
  }

  openSecret(sealed: Buffer, userId: string): Buffer {
    try {
      return this.vault.open(sealed, `mfa:secret:v1:${userId}`);
    } catch {
      throw new MfaCryptoError();
    }
  }

  /** The value stored for a recovery code (`normalized` comes from normalizeRecoveryCode). */
  hashRecoveryCode(normalized: string): string {
    return createHmac("sha256", this.recoveryKey).update(normalized).digest("hex");
  }
}

/** The crypto for this server, or a MfaNotConfiguredError when MFA_ENCRYPTION_KEY is not set. */
export function getMfaCrypto(): MfaCrypto {
  const key = getConfig().MFA_ENCRYPTION_KEY;
  if (!key) throw new MfaNotConfiguredError();
  return new MfaCrypto(key);
}
