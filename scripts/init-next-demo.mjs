// Non-destructive first-install helper for the Windows wizard.
// Existing databases are always preserved. A new path gets one random-password administrator.
import nextEnv from "@next/env";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { deploymentConfig } from "./deploy-config.mjs";

nextEnv.loadEnvConfig(process.cwd());
try {
  const { dbPath } = deploymentConfig(process.cwd(), process.env);
  if (fs.existsSync(dbPath)) {
    console.log("Existing database preserved. No records read, reset, reseeded or replaced.");
  } else {
    const result = spawnSync(
      process.execPath,
      ["--import", "tsx", "scripts/bootstrap-hms-admin.mjs"],
      {
        cwd: process.cwd(),
        env: { ...process.env, SLOTLY_DB_PATH: dbPath },
        stdio: "inherit",
      },
    );
    if (result.status !== 0) process.exitCode = 1;
  }
} catch {
  console.error("Initialization refused: check Node version, configured path and file permissions. Existing data was not reset.");
  process.exitCode = 1;
}
