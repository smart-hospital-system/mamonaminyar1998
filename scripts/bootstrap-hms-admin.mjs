#!/usr/bin/env node
/**
 * Create the first hospital administrator on a new, empty database.
 *
 * The password is generated with cryptographic randomness and displayed once.
 * Existing application records are never overwritten or seeded.
 */
import nextEnv from "@next/env";
import { DatabaseSync } from "node:sqlite";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import bcrypt from "bcryptjs";
import { deploymentConfig } from "./deploy-config.mjs";

nextEnv.loadEnvConfig(process.cwd());

// First-run provisioning must never inherit demo-mode seed or destructive actions.
delete process.env.AYBEK_ENABLE_DEMO_SEED;
delete process.env.AYBEK_ENABLE_DEMO_ACTIONS;

function option(name) {
  const index = process.argv.indexOf(`--${name}`);
  return index < 0 ? undefined : process.argv[index + 1];
}

function hasRows(file) {
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    const tables = db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
    ).all();
    for (const { name } of tables) {
      if (!/^[A-Za-z0-9_]+$/.test(name)) {
        throw new Error("Unrecognized database object; manual review required.");
      }
      if (db.prepare(`SELECT 1 FROM "${name}" LIMIT 1`).get()) return true;
    }
    return false;
  } catch (error) {
    throw new Error(
      `Existing database cannot be inspected safely: ${error instanceof Error ? error.message : "unknown error"}`,
    );
  } finally {
    db?.close();
  }
}

async function collectIdentity() {
  let name = option("name") ?? process.env.ASH_BOOTSTRAP_ADMIN_NAME;
  let email = option("email") ?? process.env.ASH_BOOTSTRAP_ADMIN_EMAIL;
  if (name && email) return { name: name.trim(), email: email.trim().toLowerCase() };

  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error("Supply --name and --email, or run this command in an interactive terminal.");
  }
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    name ||= await prompt.question("Full name of the first administrator: ");
    email ||= await prompt.question("Administrator email address: ");
  } finally {
    prompt.close();
  }
  return { name: name.trim(), email: email.trim().toLowerCase() };
}

async function main() {
  const { dbPath } = deploymentConfig(process.cwd(), process.env);
  process.env.SLOTLY_DB_PATH = dbPath;

  const sidecars = [`${dbPath}-wal`, `${dbPath}-shm`, `${dbPath}-journal`];
  if (!fs.existsSync(dbPath) && sidecars.some((file) => fs.existsSync(file))) {
    throw new Error("SQLite sidecars exist without the database file. Stop and recover manually; no setup was attempted.");
  }
  if (fs.existsSync(dbPath) && hasRows(dbPath)) {
    throw new Error("Existing database contains records. It was not changed. Use a reviewed, backed-up administrator-recovery procedure instead.");
  }

  const { name, email } = await collectIdentity();
  if (name.length < 2 || name.length > 160) throw new Error("Administrator name must contain 2–160 characters.");
  if (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    throw new Error("A valid administrator email address is required.");
  }

  const lockPath = `${dbPath}.bootstrap.lock`;
  let lock;
  let db;
  try {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    lock = fs.openSync(lockPath, "wx", 0o600);
    const { hmsDb, hNow, hUid } = await import("../lib/hms/db.ts");
    db = hmsDb();
    const password = crypto.randomBytes(32).toString("base64url");
    const passwordHash = bcrypt.hashSync(password, 12);
    const userId = hUid("usr");
    const now = hNow();

    db.exec("BEGIN IMMEDIATE");
    try {
      const currentUsers = Number(db.prepare("SELECT COUNT(*) AS n FROM hms_users").get().n);
      const tables = db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name GLOB 'hms_*' ORDER BY name"
      ).all();
      const populated = tables.some(({ name }) => {
        if (!/^hms_[a-z0-9_]+$/.test(name)) throw new Error("Unrecognized hospital table; manual review required.");
        return !!db.prepare(`SELECT 1 FROM "${name}" LIMIT 1`).get();
      });
      if (currentUsers > 0 || populated) {
        throw new Error("Hospital records or staff accounts appeared during setup. No administrator was created.");
      }

      db.prepare(
        `INSERT INTO hms_users
          (id,name,email,role,department,title,password_hash,active,created_at)
         VALUES (?,?,?,'admin','Administration','Initial Administrator',?,1,?)`
      ).run(userId, name, email, passwordHash, now);

      db.prepare(
        `INSERT INTO hms_audit
          (id,user_id,user_name,action,entity,entity_id,detail,created_at)
         VALUES (?,?,?,'created','user',?,?,?)`
      ).run(hUid("aud"), null, "Bootstrap", userId, "Initial administrator provisioned", now);

      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }

    try { fs.chmodSync(dbPath, 0o600); } catch { /* NTFS ACLs must be reviewed separately. */ }
    console.log("Initial administrator created.");
    console.log(`Login email: ${email}`);
    console.log(`Initial password: ${password}`);
    console.log("Save this password securely now. It is not written to a file or command history.");
    console.log("No demonstration staff or patient records were created.");
  } finally {
    db?.close();
    if (lock !== undefined) fs.closeSync(lock);
    if (lock !== undefined && fs.existsSync(lockPath)) fs.unlinkSync(lockPath);
  }
}

main().catch((error) => {
  console.error(`First-run setup refused/failed: ${error instanceof Error ? error.message : "unknown error"}`);
  process.exitCode = 1;
});
