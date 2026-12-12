import { describe, expect, it } from "vitest";
import { base32Decode, base32Encode, generateTotpSecret, normalizeTotpInput, otpauthUri, stepAt, totpForStep, TOTP_PERIOD_SECONDS, verifyTotp } from "@/server/auth/totp";

// RFC 6238, Appendix B: the secret is the ASCII string "12345678901234567890" and the published 8-digit codes are
// 94287082 (T=59), 07081804 (T=1111111109), 14050471 (T=1111111111), 89005924 (T=1234567890), 69279037 (T=2000000000),
// 65353130 (T=20000000000). The app uses six digits: the last six of each.
const RFC_SECRET = Buffer.from("12345678901234567890", "ascii");
const VECTORS: [number, string][] = [
  [59, "287082"],
  [1111111109, "081804"],
  [1111111111, "050471"],
  [1234567890, "005924"],
  [2000000000, "279037"],
  [20000000000, "353130"],
];

describe("TOTP (RFC 6238)", () => {
  it.each(VECTORS)("produces the published code for T=%i", (seconds, expected) => {
    expect(totpForStep(RFC_SECRET, stepAt(seconds * 1000))).toBe(expected);
  });

  it("accepts the code of the current step, and one step either side (a phone clock a little off), but no further", () => {
    const now = 1111111109 * 1000;
    const step = stepAt(now);
    expect(verifyTotp(RFC_SECRET, totpForStep(RFC_SECRET, step), now)).toBe(step);
    expect(verifyTotp(RFC_SECRET, totpForStep(RFC_SECRET, step - 1), now)).toBe(step - 1);
    expect(verifyTotp(RFC_SECRET, totpForStep(RFC_SECRET, step + 1), now)).toBe(step + 1);
    expect(verifyTotp(RFC_SECRET, totpForStep(RFC_SECRET, step - 2), now)).toBeNull();
    expect(verifyTotp(RFC_SECRET, totpForStep(RFC_SECRET, step + 2), now)).toBeNull();
  });

  it("never accepts a step that was already used, or an older one (no replay, even inside the validity window)", () => {
    const now = 1111111109 * 1000;
    const step = stepAt(now);
    const code = totpForStep(RFC_SECRET, step);
    expect(verifyTotp(RFC_SECRET, code, now, step - 1)).toBe(step);
    expect(verifyTotp(RFC_SECRET, code, now, step)).toBeNull(); // used already
    expect(verifyTotp(RFC_SECRET, code, now, step + 1)).toBeNull(); // an older step than the newest accepted
    expect(verifyTotp(RFC_SECRET, totpForStep(RFC_SECRET, step + 1), now, step)).toBe(step + 1); // the next one is still fine
  });

  it("refuses a wrong code, a code for another secret, and anything that isn't six digits", () => {
    const now = 1111111109 * 1000;
    const other = Buffer.from("another secret entirely", "ascii");
    expect(verifyTotp(RFC_SECRET, "000000", now)).toBeNull();
    expect(verifyTotp(RFC_SECRET, totpForStep(other, stepAt(now)), now)).toBeNull();
    for (const bad of ["", "12345", "1234567", "abcdef", "12 34 5", null, undefined, 123456, {}]) expect(verifyTotp(RFC_SECRET, bad, now), String(bad)).toBeNull();
  });

  it("reads the code the way people type it (spaces and dashes as apps display them)", () => {
    expect(normalizeTotpInput("287 082")).toBe("287082");
    expect(normalizeTotpInput("287-082")).toBe("287082");
    expect(normalizeTotpInput(" 287082 ")).toBe("287082");
    expect(normalizeTotpInput("28708a")).toBeNull();
    expect(verifyTotp(RFC_SECRET, "287 082", 59_000)).toBe(stepAt(59_000));
  });

  it("uses 30-second steps", () => {
    expect(TOTP_PERIOD_SECONDS).toBe(30);
    expect(stepAt(59_999)).toBe(1);
    expect(stepAt(60_000)).toBe(2);
  });
});

describe("secrets and the authenticator address", () => {
  it("base32 round-trips, ignores case, spaces and padding, and rejects other characters", () => {
    for (let n = 1; n <= 40; n++) {
      const bytes = generateTotpSecret().subarray(0, Math.min(n, 20));
      expect(base32Decode(base32Encode(bytes)).equals(bytes)).toBe(true);
    }
    expect(base32Encode(Buffer.from("foobar", "ascii"))).toBe("MZXW6YTBOI"); // RFC 4648 test vector
    expect(base32Decode("mzxw 6ytb oi======").toString("ascii")).toBe("foobar");
    expect(() => base32Decode("MZXW1")).toThrow(); // 1 is not in the alphabet
  });

  it("generates 160-bit random secrets (never the same twice)", () => {
    const a = generateTotpSecret();
    expect(a.length).toBe(20);
    expect(a.equals(generateTotpSecret())).toBe(false);
  });

  it("builds the otpauth:// address with the issuer, the account and the parameters apps expect", () => {
    const uri = otpauthUri({ secret: RFC_SECRET, account: "ana+tag@example.test", issuer: "Knowledge Base" });
    const url = new URL(uri);
    expect(url.protocol).toBe("otpauth:");
    expect(url.host).toBe("totp");
    expect(decodeURIComponent(url.pathname)).toBe("/Knowledge Base:ana+tag@example.test");
    expect(url.searchParams.get("secret")).toBe(base32Encode(RFC_SECRET));
    expect(url.searchParams.get("issuer")).toBe("Knowledge Base");
    expect(url.searchParams.get("digits")).toBe("6");
    expect(url.searchParams.get("period")).toBe("30");
    expect(url.searchParams.get("algorithm")).toBe("SHA1");
  });
});
