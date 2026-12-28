#!/usr/bin/env node
// Destructive reset is permitted only for an explicitly marked synthetic demo.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

if (process.env.AYBEK_ENABLE_DEMO_ACTIONS !== "1" || !process.argv.includes("--confirm-destroy")) {
  console.error("Refused: demo reset requires AYBEK_ENABLE_DEMO_ACTIONS=1 and --confirm-destroy.");
  process.exit(1);
}
if (!process.env.SLOTLY_DB_PATH?.trim()) {
  console.error("Refused: set SLOTLY_DB_PATH explicitly. The default database path is not accepted for destructive maintenance.");
  process.exit(1);
}

const root = process.cwd();
const runner = path.join(root, "node_modules", "tsx", "dist", "cli.mjs");
if (!fs.existsSync(runner)) {
  console.error("Refused: TypeScript runtime is unavailable; no database was opened.");
  process.exit(1);
}

const source = `
import { hmsDb, resetHmsData } from "./lib/hms/db";
const db = hmsDb();
try {
  const dropped = resetHmsData();
  console.log("Explicitly marked demo database reset. Rebuilt " + dropped + " HMS tables.");
} finally {
  db.close();
}
`;
const result = spawnSync(process.execPath, [runner, "-e", source], {
  cwd: root,
  env: { ...process.env, SLOTLY_SKIP_SEED: "1" },
  encoding: "utf8",
});
if (result.stdout) process.stdout.write(result.stdout);
if (result.status !== 0) {
  console.error("Reset refused or failed. The database must be explicitly marked mode=demo; production and unclassified databases are never reset.");
  process.exit(1);
}
