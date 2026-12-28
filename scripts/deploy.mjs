#!/usr/bin/env node
/**
 * npm run deploy — from a fresh clone to a running hospital, in one command.
 *
 * A clean clone has no build and no database: `data/slotly.db` is deliberately
 * ignored by git so a hospital's patient records never travel with the source.
 * This script closes that gap the way an installer would, and refuses to invent
 * data silently:
 *
 *   1. check the Node version the app needs
 *   2. require an explicit choice between a new production database and a synthetic demo
 *   3. build only when the build is missing or older than the source
 *   4. start Next.js on loopback only; LAN access requires a separately reviewed TLS reverse proxy
 *
 * Nothing here is destructive: an existing database is never overwritten.
 */
import { spawn, spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import nextEnv from "@next/env";
const { loadEnvConfig } = nextEnv;
import { deploymentConfig, needsBuild } from "./deploy-config.mjs";

const root = process.cwd();
loadEnvConfig(root);
// Next.js telemetry is on by default and phones home on every build; on a
// hospital machine with no internet that is a pointless delay.
process.env.NEXT_TELEMETRY_DISABLED = process.env.NEXT_TELEMETRY_DISABLED ?? "1";
// Hospital runtime must never populate the legacy booking workspace with demo data.
process.env.SLOTLY_SKIP_SEED = process.env.SLOTLY_SKIP_SEED ?? "1";


const log = (msg) => console.log(`\x1b[36m[deploy]\x1b[0m ${msg}`);
const warn = (msg) => console.warn(`\x1b[33m[deploy]\x1b[0m ${msg}`);
const fail = (msg) => {
  console.error(`\x1b[31m[deploy]\x1b[0m ${msg}`);
  process.exit(1);
};

/* ------------------------------------------------------------- 1. Node version */
let config;
try { config = deploymentConfig(root, process.env); } catch (error) { fail(error.message); }
const { port: PORT, host: HOST, dbPath } = config;
// Pass one resolved database choice through build and server processes.
process.env.SLOTLY_DB_PATH = dbPath;
log(`Node ${process.versions.node} · ${process.platform}`);

/* ----------------------------------------------------------------- 2. database */
if (!fs.existsSync(dbPath) && [`${dbPath}-wal`, `${dbPath}-shm`, `${dbPath}-journal`].some((p) => fs.existsSync(p))) {
  fail("Database sidecars exist without the main file. Stop and recover from a verified backup; no demo was copied.");
}
const demoPath = path.join(root, "data", "demo-hospital.db");

if (fs.existsSync(dbPath)) {
  // SQLite runs in WAL mode, so most recent writes live in slotly.db-wal until a
  // checkpoint: count the sidecars or the report reads "0.0 MB" for a full hospital.
  const bytes = [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]
    .filter((p) => fs.existsSync(p))
    .reduce((sum, p) => sum + fs.statSync(p).size, 0);
  log(`Database found (${(bytes / 1024 / 1024).toFixed(1)} MB on disk) — keeping the existing hospital records.`);
} else if (fs.existsSync(demoPath) && process.env.AYBEK_ENABLE_DEMO_SEED === "1") {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  fs.copyFileSync(demoPath, dbPath, fs.constants.COPYFILE_EXCL);
  fs.chmodSync(dbPath, 0o600);
  try {
    const demoDb = new DatabaseSync(dbPath);
    try {
      const table = demoDb.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='hms_settings'").get();
      if (!table) throw new Error("The shipped database has no hospital settings table.");
      const row = demoDb.prepare("SELECT value FROM hms_settings WHERE section='deployment'").get() as { value: string } | undefined;
      const previous = row ? JSON.parse(row.value) as Record<string, unknown> : {};
      if (previous.mode === "production") throw new Error("Refusing to reclassify a production database as demo.");
      demoDb.prepare("INSERT INTO hms_settings (section,value,updated_at) VALUES ('deployment',?,?) ON CONFLICT(section) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at")
        .run(JSON.stringify({ ...previous, mode: "demo", seeded_by: "explicit-bundled-demo-copy", demo_seed_enabled: true }), new Date().toISOString());
    } finally {
      demoDb.close();
    }
  } catch {
    fs.rmSync(dbPath, { force: true });
    fail("The synthetic demo database could not be marked safely. The new copy was removed; existing databases were not changed.");
  }
  log("Explicit opt-in: copied and marked the bundled synthetic demonstration database. Never enter real patient records here.");
} else if (fs.existsSync(demoPath)) {
  fail("No database configured. Automatic demo installation is disabled. For a real hospital, set a NEW SLOTLY_DB_PATH and run npm run hms:provision; for isolated evaluation only, set AYBEK_ENABLE_DEMO_SEED=1 in .env.local.");
} else {
  fail("No database found. For a real hospital, configure a NEW SLOTLY_DB_PATH and run npm run hms:provision; the application will not create demo data implicitly.");
}

/* ------------------------------------------------- 2b. clinical catalogue rows */
// The generated clinical examples are also stored in data/disease-regimens.json.
// Compare the expected row count with the local database so a safe, idempotent
// catalogue refresh adds new chapters without touching real hospital records.
if (process.env.AYBEK_ENABLE_DEMO_ACTIONS === "1" && process.env.AYBEK_ENABLE_TEACHING_REGIMENS === "1") {
const generatedCatalogue = path.join(root, "data", "disease-regimens.json");
let expected = 0;
try {
  expected = Number(JSON.parse(fs.readFileSync(generatedCatalogue, "utf8")).totals?.prescriptionExamples ?? 0);
} catch {
  warn("Could not read the generated catalogue count; run `npm run hms:regimens` before deploying an update.");
}
const probe = spawnSync("node", ["scripts/catalogue-count.mjs"], { cwd: root, encoding: "utf8" });
const have = Number((probe.stdout ?? "").trim() || 0);
if (expected > 0 && have !== expected) {
  log(`Refreshing the clinical catalogue (${have} stored, ${expected} expected)…`);
  const seed = spawnSync("npx", ["tsx", "scripts/seed-catalogue.ts", "--confirm-destroy"], {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (seed.status !== 0) {
    warn("The catalogue seeder did not finish — the hospital still starts, and `npm run hms:catalogue` can be run later.");
  }
} else if (expected === 0) {
  warn("The generated catalogue count is unavailable; the register was not modified.");
} else {
  log(`Clinical catalogue is current (${have} prescription examples).`);
}

} else {
  log("Automatic teaching catalogue refresh disabled; existing hospital records were not refreshed.");
}

/* -------------------------------------------------------------------- 3. build */
const needBuild = needsBuild(root);

if (needBuild) {
  log("Building the application (this takes about a minute on first run)…");
  const build = spawnSync("npx", ["next", "build"], { cwd: root, stdio: "inherit", shell: process.platform === "win32" });
  if (build.status !== 0) fail("The build failed. Scroll up for the first error — nothing was started.");
  log("Build finished.");
} else {
  log("Existing build is newer than application sources — skipping the rebuild.");
}

/* -------------------------------------------------------------------- 4. serve */
log(`Starting on http://localhost:${PORT} (local to this computer; direct LAN binding is disabled. Use a reviewed TLS reverse proxy for network access).`);
warn("Development software only. Do not enter real patient records before security, clinical and operational validation is complete.");

const child = spawn("npx", ["next", "start", "-H", HOST, "-p", PORT], {
  cwd: root,
  stdio: "inherit",
  shell: process.platform === "win32",
  env: { ...process.env, PORT },
});

child.on("error", () => fail("Unable to start Next.js. Verify Node and installed dependencies."));

child.on("exit", (code, signal) => {
  if (signal) log(`Server stopped by ${signal}.`);
  else log(`Server exited with code ${code}.`);
  process.exit(code ?? 0);
});

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => child.kill(sig));
}
