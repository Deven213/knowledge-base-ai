// The length rules for a password, in ONE place. The server's validation (server/auth/password.ts) and every form
// that creates or changes a password read these numbers, so the rule can't drift between the browser and the server
// (the server is always the one that decides: a browser check is only a convenience).
//
// Why 12: it is long enough that guessing a randomly chosen password is out of reach, and short enough to remember as a
// few words. It was 4 before; accounts created back then keep working exactly as they are (the rule is only applied when
// a password is CHOSEN: at invitation, at a change, at a reset), see the sign-in route for the gentle reminder those
// accounts get. scripts/owner-recover.mjs mirrors these two numbers (tests/owner-recovery.test.ts proves it).

/** The shortest password a person may choose, in characters. */
export const PASSWORD_MIN_LENGTH = 12;

/** The longest (a sanity limit, so a request can't make hashing expensive). */
export const PASSWORD_MAX_LENGTH = 200;
