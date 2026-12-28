#!/usr/bin/env node
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { loadEnvConfig } from "@next/env";
import { scoreCode } from "../lib/hms/passwords";

function preparePrivateDirectory(directory: string): void {
  if (fs.existsSync(directory)) {
    const stat = fs.lstatSync(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      throw new Error("The database directory must be a real directory, not a file or symbolic link.");
    }
    if (fs.readdirSync(directory).length > 0) {
      throw new Error("The database directory is not empty. Choose a new, dedicated directory; existing files and backups will not be changed.");
    }
  } else {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  }

  if (process.platform === "win32") {
    const username = process.env.USERNAME?.trim();
    if (!username) throw new Error("The current Windows account could not be identified; cannot secure the database directory.");
    const account = process.env.USERDOMAIN?.trim()
      ? `${process.env.USERDOMAIN}\\${username}`
      : username;

    // The dedicated directory must not inherit read access from a shared parent.
    // SYSTEM and local Administrators retain recovery access.
    execFileSync("icacls", [
      directory,
      "/inheritance:r",
      "/grant:r",
      `${account}:(OI)(CI)F`,
      "/grant",
      "BUILTIN\\Administrators:(OI)(CI)F",
      "/grant",
      "NT AUTHORITY\\SYSTEM:(OI)(CI)F",
    ], { stdio: "pipe" });
  } else {
    fs.chmodSync(directory, 0o700);
  }
}

function readLine(prompt: string): Promise<string> {
  const rl = createInterface({ input: stdin, output: stdout });
  return rl.question(prompt).finally(() => rl.close());
}

function readHidden(prompt: string): Promise<string> {
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
    return Promise.reject(new Error("Run this command in an interactive local terminal. Password input is hidden and is never accepted from argv or environment variables."));
  }

  return new Promise((resolve, reject) => {
    let value = "";
    const cleanup = () => {
      stdin.removeListener("data", onData);
      try { stdin.setRawMode(false); } catch { /* terminal may already be closing */ }
      stdin.pause();
      stdout.write("\n");
    };
    const onData = (chunk: Buffer | string) => {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      for (const byte of bytes) {
        if (byte === 3) {
          cleanup();
          reject(new Error("Provisioning cancelled."));
          return;
        }
        if (byte === 13 || byte === 10) {
          cleanup();
          resolve(value);
          return;
        }
        if (byte === 8 || byte === 127) {
          value = value.slice(0, -1);
          continue;
        }
        if (byte >= 32 && byte <= 126 && value.length < 256) {
          value += String.fromCharCode(byte);
        }
      }
    };

    stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", onData);
  });
}

async function main() {
  loadEnvConfig(process.cwd());
  const configuredPath = process.env.SLOTLY_DB_PATH?.trim();
  if (!configuredPath) {
    throw new Error("Set SLOTLY_DB_PATH in .env.local to a NEW database path before provisioning. The default database path is not accepted.");
  }

  const target = path.resolve(process.cwd(), configuredPath);
  const sidecars = [`${target}-wal`, `${target}-shm`, `${target}-journal`];
  if (fs.existsSync(target) || sidecars.some((file) => fs.existsSync(file))) {
    throw new Error("Provisioning requires a new path. Existing databases and SQLite sidecars are never opened, replaced or merged.");
  }

  const name = (await readLine("Initial administrator full name: ")).trim();
  const email = (await readLine("Initial administrator email: ")).trim().toLowerCase();
  const password = await readHidden("Create a strong administrator password (input hidden): ");
  const confirmation = await readHidden("Confirm administrator password (input hidden): ");
  if (password !== confirmation) throw new Error("The two passwords did not match.");
  if (!scoreCode(password).acceptable) {
    throw new Error("Password does not meet the hospital strength policy. Use at least 12 mixed characters, avoid common words and repeated sequences.");
  }

  preparePrivateDirectory(path.dirname(target));
  const fd = fs.openSync(target, "wx", 0o600);
  fs.closeSync(fd);
  let ownsNewFile = true;
  let database: { close: () => void } | undefined;

  try {
    // Must be set before importing the DB module: this app shares a SQLite file
    // with an older booking workspace whose demo seeder must remain disabled.
    process.env.SLOTLY_DB_PATH = target;
    process.env.SLOTLY_SKIP_SEED = "1";
    delete process.env.AYBEK_ENABLE_DEMO_SEED;

    const [{ hmsDb }, { provisionHmsOwner }] = await Promise.all([
      import("../lib/hms/db"),
      import("../lib/hms/provision"),
    ]);
    const db = hmsDb();
    database = db;
    const owner = provisionHmsOwner(db, { name, email, password });
    db.close();
    database = undefined;
    ownsNewFile = false;
    console.log(`Initial administrator provisioned: ${owner.email}`);
    console.log("Created a production-mode database with one administrator and no demo accounts or synthetic patient records.");
    console.log("The database directory is private. The adjacent license.key inherits the same directory protection; protect all exported backups the same way.");
  } catch (error) {
    database?.close();
    if (ownsNewFile) {
      for (const file of [target, ...sidecars]) {
        try { fs.rmSync(file, { force: true }); } catch { /* do not mask the provisioning error */ }
      }
    }
    throw error;
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Unexpected provisioning failure.";
  console.error(`Provisioning refused/failed: ${message}`);
  process.exitCode = 1;
});
