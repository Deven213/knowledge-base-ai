#!/usr/bin/env node
// A safe place to try the app on your own computer WITH the demo account switched on: `npm run dev:demo`.
//
//   npm run dev:demo               next dev on http://demo.localhost:3500 with an EMPTY throwaway database (data-mock/dev-demo/), a throwaway
//                                  owner, a throwaway demo account whose email and password the sign-in page shows, and the fake Gemini stand-in.
//   npm run dev:demo -- --port N   another port (not 3000, where your normal app runs)
//
// What it does NOT do: read .env, open your data/ folder, change .env, reach any real AI service or any other computer. It builds the app's
// environment itself (the same way scripts/mock-consultations.mjs does, which this file reuses), so the demo settings exist only in this
// process. Your real database never gets a demo account. The throwaway passwords are written to data-mock/dev-demo/CREDENTIALS.txt (ignored by git).
//
// Production is unaffected: the demo account exists there only if DEMO_USER_PASSWORD (and, to show it, DEMO_SHOW_CREDENTIALS=true) is set in the
// host's own environment. Nothing in this file is read by the app.

import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertIsolated, buildMockEnv, buildMockServerEnv, GUARD_PATH, REPO_ROOT } from "./mock-consultations.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));

export const DEFAULT_DEV_PORT = 3500;
export const DEFAULT_STANDIN_PORT = 3298;
export const DEMO_EMAIL = "demo@mock.test";
const OWNER_EMAIL = "dev-owner@mock.test";

export function devDemoPaths(repoRoot = REPO_ROOT) {
  const root = path.join(repoRoot, "data-mock", "dev-demo");
  const run = path.join(root, "run");
  return { root, db: path.join(root, "db"), audio: path.join(root, "audio"), run, tmp: path.join(run, "tmp"), secrets: path.join(run, "secrets.json"), credentials: path.join(root, "CREDENTIALS.txt"), appOut: path.join(run, "app.log"), standInOut: path.join(run, "stand-in.log") };
}

/** Letters and digits that cannot be mistaken for each other (no 0/O, 1/l/I): a demo password people may have to type. */
const READABLE = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
export function readablePassword(length = 16, random = crypto.randomInt) {
  return Array.from({ length }, () => READABLE[random(READABLE.length)]).join("");
}

export function generateDevDemoSecrets(random = crypto.randomBytes) {
  return {
    ownerEmail: OWNER_EMAIL,
    ownerPassword: random(18).toString("base64url"),
    demoEmail: DEMO_EMAIL,
    demoPassword: readablePassword(),
    // Throwaway keys that exist only for this folder: they seal nothing that matters.
    encryptionKey: random(32).toString("base64"),
    mfaKey: random(32).toString("base64"),
  };
}

/**
 * The complete environment of the dev server: the mock environment (no real keys, throwaway data folder, fake AI), then the demo account
 * and the settings a development server needs. Every value is a string; empty ones are deliberate (they stop .env from filling them in).
 */
export function buildDevDemoEnv({ paths, port, standInPort, secrets, parentEnv = process.env }) {
  const base = `http://demo.localhost:${port}`;
  return {
    ...buildMockEnv({ paths, appPort: port, mockPort: standInPort, secrets, parentEnv }),
    NODE_ENV: "development",
    APP_BASE_URL: base,
    // The demo account: switched on only here, shown on the sign-in page, in its own "Demo workspace".
    DEMO_USER_EMAIL: secrets.demoEmail,
    DEMO_USER_PASSWORD: secrets.demoPassword,
    DEMO_SHOW_CREDENTIALS: "true",
    // So two-step verification can be tried too (the key seals authenticator secrets in this throwaway database only).
    MFA_ENCRYPTION_KEY: secrets.mfaKey,
  };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(test, { timeoutMs, everyMs = 500 }) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    try {
      const value = await test();
      if (value) return value;
    } catch {
      /* not yet */
    }
    if (Date.now() > until) return null;
    await sleep(everyMs);
  }
}
const portAnswers = (port) =>
  new Promise((resolve) => {
    const socket = net.connect({ host: "127.0.0.1", port });
    socket.once("connect", () => (socket.destroy(), resolve(true)));
    socket.once("error", () => resolve(false));
  });
function killTree(child) {
  if (!child?.pid || child.exitCode !== null) return;
  try {
    if (process.platform === "win32") execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    else child.kill("SIGTERM");
  } catch {
    /* already gone */
  }
}

function loadOrCreateSecrets(paths) {
  try {
    return JSON.parse(fs.readFileSync(paths.secrets, "utf8"));
  } catch {
    const secrets = generateDevDemoSecrets();
    fs.mkdirSync(paths.run, { recursive: true });
    fs.writeFileSync(paths.secrets, JSON.stringify(secrets, null, 2));
    return secrets;
  }
}

function writeCredentials(paths, secrets, base) {
  fs.writeFileSync(
    paths.credentials,
    [
      `Throwaway accounts for the DEV DEMO copy of the app only: ${base}`,
      "They do not exist in your real app. This folder (data-mock) is ignored by git. Do not reuse these passwords anywhere.",
      "",
      `Demo account (the one the sign-in page shows)  email: ${secrets.demoEmail}   password: ${secrets.demoPassword}`,
      `Owner and Super Admin (team, platform)          email: ${secrets.ownerEmail}   password: ${secrets.ownerPassword}`,
      "",
    ].join("\n"),
  );
}

async function start({ port, standInPort, realDataDir }) {
  const paths = devDemoPaths();
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 3000) throw new Error("Choose a port from 1024 to 65535 that is not 3000 (where your normal app runs).");
  assertIsolated({ root: paths.root, db: paths.db, audio: paths.audio }, realDataDir);
  for (const p of [port, standInPort]) if (await portAnswers(p)) throw new Error(`Port ${p} is already in use by another program. Stop it or choose another port (--port).`);

  for (const dir of [paths.run, paths.tmp, paths.db, paths.audio]) fs.mkdirSync(dir, { recursive: true });
  const secrets = loadOrCreateSecrets(paths);
  const base = `http://demo.localhost:${port}`;
  writeCredentials(paths, secrets, base);

  const children = [];
  let stopping = false;
  const shutdown = (code = 0) => {
    stopping = true;
    children.forEach(killTree);
    process.exit(code);
  };
  for (const signal of ["SIGINT", "SIGTERM", "SIGBREAK"]) process.on(signal, () => shutdown(0));
  process.on("exit", () => children.forEach(killTree));

  const standInOut = fs.openSync(paths.standInOut, "a");
  const standIn = spawn(process.execPath, [path.join(HERE, "fake-gemini.mjs"), "--port", String(standInPort)], {
    env: buildMockServerEnv({ shutdownToken: crypto.randomBytes(8).toString("hex") }),
    stdio: ["ignore", standInOut, standInOut],
    windowsHide: true,
  });
  children.push(standIn);

  const appOut = fs.openSync(paths.appOut, "a");
  const nextBin = path.join(REPO_ROOT, "node_modules", "next", "dist", "bin", "next");
  const app = spawn(process.execPath, [nextBin, "dev", "--webpack", "-p", String(port), "-H", "127.0.0.1"], {
    cwd: REPO_ROOT,
    env: buildDevDemoEnv({ paths, port, standInPort, secrets }),
    stdio: ["ignore", appOut, appOut],
    windowsHide: true,
  });
  children.push(app);
  for (const child of children) {
    child.once("exit", (code) => {
      if (!stopping) {
        console.error(`${child === app ? "The dev server" : "The stand-in"} stopped (exit ${code}). See ${child === app ? paths.appOut : paths.standInOut}`);
        shutdown(1);
      }
    });
  }

  console.log("Starting the dev server (the first page takes a little while to compile)...");
  const up = await waitFor(async () => (await fetch(`http://127.0.0.1:${port}/login`, { signal: AbortSignal.timeout(60_000) })).status === 200, { timeoutMs: 180_000, everyMs: 1500 });
  if (!up) {
    console.error(`The dev server did not come up. See ${paths.appOut}`);
    return shutdown(1);
  }
  console.log(
    [
      "",
      "Dev demo is running. Your real app, .env and database were not touched.",
      `  Open:             ${base}   (this address, not localhost: it keeps its own cookies)`,
      `  Demo + owner:     ${paths.credentials}   (throwaway accounts; the demo one is also shown on the sign-in page)`,
      `  Database:         ${paths.db}   (empty, made for this)`,
      "",
      "Stop it with Ctrl+C in this window.",
    ].join("\n"),
  );
  await new Promise(() => {});
}

function parseArgs(argv) {
  const out = { port: DEFAULT_DEV_PORT, standInPort: DEFAULT_STANDIN_PORT, realDataDir: path.join(REPO_ROOT, "data") };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--port") out.port = Number(argv[++i]);
    else if (argv[i] === "--stand-in-port") out.standInPort = Number(argv[++i]);
    else if (argv[i] === "--real-data-dir") out.realDataDir = path.resolve(argv[++i] ?? "");
    else throw new Error(`Unknown option ${argv[i]}. Usage: npm run dev:demo [-- --port ${DEFAULT_DEV_PORT}]`);
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // This launcher only ever talks to this computer; refuse anything else.
  createRequire(import.meta.url)(GUARD_PATH);
  start(parseArgs(process.argv.slice(2))).catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
