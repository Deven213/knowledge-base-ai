/**
 * Devanagari (०-९) and Gujarati (૦-૯) digits to 0-9, so a value or a source marker written in them is still the same value:
 * "[૨]" is the source marker [2], and "૩૨%" is 32 %. Documents, citations and doses all use Western digits.
 */
export function normalizeDigits(s: string): string {
  return s.replace(/[०-९૦-૯]/g, (d) => String(d.charCodeAt(0) - (d.charCodeAt(0) >= 0x0ae6 ? 0x0ae6 : 0x0966)));
}
