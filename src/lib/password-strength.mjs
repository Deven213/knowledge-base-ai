// What makes a password too easy to guess, beyond its length. Pure and dependency-free, so the application
// (server/auth/password.ts) and the operator script (scripts/owner-recover.mjs) run exactly the same rules.
//
// This is NOT a breached-password lookup (that needs a large corpus or a network call that would send password
// material to a third party). It refuses the passwords attackers try first: the well-known ones, a known word with
// digits or symbols added ("Password123456!"), a short pattern repeated, keyboard walks, counting sequences, and
// No composition rules (upper/lower/symbol) and no "can't contain your name" rule: length is what counts, and a rule that
// rejects a sensible passphrase for a technical reason does more harm than good (the password can't BE the email address: that
// check lives next to the length rules).

/** Lower-case words and phrases that are on every attacker's first list. Matched after stripping punctuation, digits at either end, and common letter swaps (0→o, 1→l, 3→e, 4→a, 5→s, 7→t, @→a, $→s). */
const COMMON = new Set([
  "password", "passwort", "passphrase", "passcode", "letmein", "welcome", "admin", "administrator", "root", "login", "logon", "master",
  "hello", "hellothere", "monkey", "dragon", "sunshine", "princess", "football", "baseball", "basketball", "soccer", "hockey", "cricket",
  "iloveyou", "loveyou", "ilovemyself", "trustno", "abcdef", "abcdefgh", "abcdefghijkl", "secret", "changeme", "changeit", "default", "guest",
  "user", "test", "testing", "tester", "temp", "temporary", "whatever", "freedom", "shadow", "superman", "batman", "spiderman", "starwars",
  "pokemon", "michael", "jessica", "ashley", "charlie", "daniel", "thomas", "jordan", "hunter", "ranger", "harley", "buster", "matrix",
  "summer", "winter", "spring", "autumn", "january", "february", "march", "april", "may", "june", "july", "august", "september", "october",
  "november", "december", "mustang", "access", "flower", "computer", "internet", "cheese", "cookie", "banana", "orange", "purple", "yellow",
  "silver", "golden", "diamond", "killer", "joshua", "george", "andrew", "nicole", "london", "newyork", "india", "mumbai", "delhi", "gujarat",
  "hospital", "doctor", "patient", "clinic", "health", "healthcare", "medical", "knowledge", "knowledgebase", "database", "company", "office",
  "qwerty", "qwertyuiop", "qwertyui", "asdfghjkl", "asdfgh", "zxcvbnm", "zxcvbn", "qazwsx", "qazwsxedc", "zaq", "wsx", "qweasd", "qweasdzxc", "1qaz2wsx",
  "1q2w3e", "1q2w3e4r", "1q2w3e4r5t", "qwe", "asd", "zxc", "pass", "pass1234", "p455w0rd", "iloveu", "lovely", "babygirl", "liverpool", "arsenal",
  "chelsea", "barcelona", "manchester", "ferrari", "porsche", "mercedes", "cowboys", "yankees", "naruto", "minecraft", "fortnite",
]);

const LEET = { 0: "o", 1: "l", 3: "e", 4: "a", 5: "s", 7: "t", "@": "a", $: "s" };
const KEYBOARD = ["qwertyuiopasdfghjklzxcvbnm", "1234567890", "qazwsxedcrfvtgbyhnujmikolp", "abcdefghijklmnopqrstuvwxyz"];

const squash = (p) => p.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}@$]/gu, "");
const deleet = (p) => p.replace(/[013457@$]/g, (c) => LEET[c] ?? c).replace(/[^a-z]/g, "");

/** The smallest unit that, repeated, makes up the whole string ("abcabcabc" → "abc"); the string itself when it has none. */
function repeatedUnit(s) {
  for (let size = 1; size <= s.length / 2; size++) {
    if (s.length % size === 0 && s.slice(0, size).repeat(s.length / size) === s) return s.slice(0, size);
  }
  return s;
}

function isCountingRun(s) {
  if (s.length < 6 || !/^\d+$/.test(s)) return false;
  const steps = new Set();
  for (let i = 1; i < s.length; i++) steps.add(((Number(s[i]) - Number(s[i - 1])) + 10) % 10);
  return steps.size === 1 && (steps.has(0) || steps.has(1) || steps.has(9));
}

function isKeyboardWalk(s) {
  if (s.length < 6) return false;
  return KEYBOARD.some((row) => row.includes(s) || [...row].reverse().join("").includes(s));
}

/** True when the password is (a trivial variation of) something on the common list. */
export function isCommonPassword(password) {
  const base = squash(String(password));
  if (!base) return true;
  const undecorated = base.replace(/^\d+|\d+$/g, "");
  const candidates = new Set([base, undecorated, deleet(base), deleet(undecorated)]);
  for (const candidate of [...candidates]) candidates.add(repeatedUnit(candidate));
  for (const candidate of candidates) {
    if (candidate && (COMMON.has(candidate) || isKeyboardWalk(candidate) || isCountingRun(candidate))) return true;
  }
  return isKeyboardWalk(base) || isCountingRun(base);
}

/** Null when nothing about the password is predictable; otherwise a message the person can act on. */
export function predictablePasswordProblem(password) {
  if (isCommonPassword(password)) return "That password is too easy to guess. Choose a longer, less predictable one (a few unrelated words works well).";
  return null;
}
