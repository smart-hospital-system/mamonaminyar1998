#!/usr/bin/env node
/**
 * Standalone offline-disc first administrator bootstrap.
 * The build script replaces the schema marker with the exact current HMS DDL.
 * This file deliberately uses only Node built-ins and bcryptjs from the standalone
 * application dependency tree. No TSX, npm install, demo database, or network is needed.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { createInterface } from "node:readline/promises";
import bcrypt from "bcryptjs";

const HMS_SCHEMA_SQL = /*__HMS_SCHEMA_SQL__*/;
const DEMO_IDS = new Set([
  "usr_admin", "usr_arash", "usr_evelyn", "usr_yusuf", "usr_laila",
  "usr_zahra", "usr_samir", "usr_nadia", "usr_reza",
]);

const root = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(root, "data");
const dbFile = path.join(dataDir, "slotly.db");
const lockFile = dbFile + ".bootstrap.lock";
const uid = (prefix) => prefix + "_" + crypto.randomUUID();
const now = () => new Date().toISOString();

function hasRows(db, tables) {
  for (const row of tables) {
    if (!/^[A-Za-z0-9_]+$/.test(row.name)) {
      throw new Error("Unrecognized database object; manual review required.");
    }
    if (db.prepare('SELECT 1 FROM "' + row.name + '" LIMIT 1').get()) return true;
  }
  return false;
}

function createAdmin(db, identity, password, action = "created") {
  const id = uid("usr");
  db.prepare(
    "INSERT INTO hms_users (id,name,email,role,department,title,password_hash,active,created_at) " +
      "VALUES (?,?,?,'admin','Administration','Hospital Administrator',?,1,?)",
  ).run(id, identity.name, identity.email, bcrypt.hashSync(password, 12), now());
  db.prepare(
    "INSERT INTO hms_audit (id,user_id,user_name,action,entity,entity_id,detail,created_at) " +
      "VALUES (?,NULL,'Bootstrap',?,'user',?,?,?)",
  ).run(uid("aud"), action, id, "Administrator provisioned by the offline first-run helper", now());
}

async function collectIdentity(prompt) {
  const name = (await prompt.question("First administrator full name: ")).trim();
  const email = (await prompt.question("First administrator email: ")).trim().toLowerCase();
  if (name.length < 2 || name.length > 160) throw new Error("Name must be 2–160 characters.");
  if (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    throw new Error("Enter a valid email address.");
  }
  return { name, email };
}

async function main() {
  fs.mkdirSync(dataDir, { recursive: true });
  if (!fs.existsSync(dbFile) && ["-wal","-shm","-journal"].some((suffix) => fs.existsSync(dbFile + suffix))) {
    throw new Error("SQLite sidecars exist without the database file. Stop and recover manually; no setup was attempted.");
  }
  let lock;
  let db;
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    lock = fs.openSync(lockFile, "wx", 0o600);
    db = new DatabaseSync(dbFile);
    const tables = db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    ).all();
    const hasUserTable = tables.some((row) => row.name === "hms_users");

    if (hasUserTable) {
      const users = db.prepare(
        "SELECT id,name,email,role,active FROM hms_users",
      ).all();
      const activeDemo = users.filter((user) => DEMO_IDS.has(user.id) && user.active === 1);
      const realAdmins = users.filter(
        (user) => user.role === "admin" && user.active === 1 && !DEMO_IDS.has(user.id),
      );

      if (activeDemo.length > 0) {
        console.log("Legacy public demonstration accounts are active in this database.");
        console.log("This action disables only the known built-in demo users and their sessions.");
        console.log("Patient, prescription, invoice, stock, audit and other staff records are preserved.");
        const confirmation = (await prompt.question(
          "Type DEACTIVATE-DEMO to continue: ",
        )).trim();
        if (confirmation !== "DEACTIVATE-DEMO") {
          throw new Error("Conversion cancelled; database was not changed.");
        }

        const identity = realAdmins.length > 0 ? null : await collectIdentity(prompt);
        const password = identity ? crypto.randomBytes(32).toString("base64url") : null;
        const ids = [...DEMO_IDS];
        const placeholders = ids.map(() => "?").join(",");
        db.exec("BEGIN IMMEDIATE");
        try {
          db.prepare(
            "UPDATE hms_users SET active=0 WHERE id IN (" + placeholders + ")",
          ).run(...ids);
          db.prepare(
            "DELETE FROM hms_sessions WHERE user_id IN (" + placeholders + ")",
          ).run(...ids);
          if (identity) {
            createAdmin(db, identity, password, "legacy_demo_accounts_deactivated");
          } else {
            db.prepare(
              "INSERT INTO hms_audit (id,user_id,user_name,action,entity,detail,created_at) " +
                "VALUES (?,NULL,'Bootstrap','legacy_demo_accounts_deactivated','user',?,?)",
            ).run(uid("aud"), "Built-in demo accounts disabled; existing administrator retained", now());
          }
          db.exec("COMMIT");
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }

        console.log("Built-in demo accounts disabled. Hospital records were preserved.");
        if (identity) {
          console.log("Login email: " + identity.email);
          console.log("Initial password (shown once): " + password);
          console.log("Save this password securely; it is not written to a file.");
        } else {
          console.log("The existing non-demo administrator remains active.");
        }
        return;
      }

      if (realAdmins.length > 0) {
        console.log("An active non-demo administrator is already configured. Database preserved.");
        return;
      }
      if (users.length > 0) {
        throw new Error(
          "Existing staff accounts exist but no active non-demo administrator is available. " +
            "Use a reviewed access-recovery procedure; no records were changed.",
        );
      }
    }

    if (hasRows(db, tables)) {
      throw new Error(
        "Database contains records but no usable hospital administrator. " +
          "Stop and use a reviewed access-recovery procedure; no data was changed.",
      );
    }

    db.exec(HMS_SCHEMA_SQL);
    const identity = await collectIdentity(prompt);
    const password = crypto.randomBytes(32).toString("base64url");
    db.exec("BEGIN IMMEDIATE");
    try {
      if (db.prepare("SELECT 1 FROM hms_users LIMIT 1").get()) {
        throw new Error("Another setup process created an administrator.");
      }
      createAdmin(db, identity, password, "created");
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }

    try {
      fs.chmodSync(dbFile, 0o600);
    } catch {
      console.warn("Set a private Windows ACL on data\\slotly.db.");
    }
    console.log("Initial administrator created. No demo patients or shared accounts were created.");
    console.log("Login email: " + identity.email);
    console.log("Initial password (shown once): " + password);
    console.log("Save this password securely; it is not written to a file.");
  } finally {
    prompt.close();
    if (db) db.close();
    if (lock !== undefined) fs.closeSync(lock);
    if (lock !== undefined && fs.existsSync(lockFile)) fs.unlinkSync(lockFile);
  }
}

main().catch((error) => {
  console.error("First-run setup refused: " + error.message);
  process.exitCode = 1;
});
