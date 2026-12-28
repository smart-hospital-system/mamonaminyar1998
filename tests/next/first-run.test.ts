import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import bcrypt from "bcryptjs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function tempDb() {
  const dir = mkdtempSync(join(tmpdir(), "ash-first-run-"));
  return { dir, path: join(dir, "hospital.sqlite3"), cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

function childEnv(dbPath: string, demo = false): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, SLOTLY_DB_PATH: dbPath };
  delete env.AYBEK_ENABLE_DEMO_SEED;
  delete env.AYBEK_ENABLE_DEMO_ACTIONS;
  if (demo) env.AYBEK_ENABLE_DEMO_SEED = "1";
  return env;
}

function runTs(dbPath: string, code: string, demo = false) {
  return spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "--eval", code], {
    cwd: process.cwd(), env: childEnv(dbPath, demo), encoding: "utf8",
  });
}

test("fresh hospital database does not auto-create demo users or synthetic patient records", () => {
  const fixture = tempDb();
  try {
    const code = `
      import { hmsDb, hmsReady } from "./lib/hms/db";
      const db = hmsDb();
      let error = "";
      try { hmsReady(); } catch (e) { error = String(e.message); }
      const count = (table) => Number(db.prepare("SELECT COUNT(*) AS n FROM " + table).get().n);
      console.log(JSON.stringify({
        error,
        hmsUsers: count("hms_users"),
        hmsPatients: count("hms_patients"),
        bookingUsers: count("users"),
        customers: count("customers")
      }));
      db.close();
    `;
    const result = runTs(fixture.path, code);
    assert.equal(result.status, 0, result.stderr);
    const state = JSON.parse(result.stdout.trim());
    assert.match(state.error, /npm run hms:bootstrap-admin/);
    assert.equal(state.hmsUsers, 0);
    assert.equal(state.hmsPatients, 0);
    assert.equal(state.bookingUsers, 0);
    assert.equal(state.customers, 0);
  } finally { fixture.cleanup(); }
});

test("synthetic demo seed runs only after explicit environment opt-in", () => {
  const fixture = tempDb();
  try {
    const code = `
      import { hmsDb, hmsReady } from "./lib/hms/db";
      const db = hmsReady();
      const count = (table) => Number(db.prepare("SELECT COUNT(*) AS n FROM " + table).get().n);
      console.log(JSON.stringify({ hmsUsers: count("hms_users"), hmsPatients: count("hms_patients"), bookingUsers: count("users") }));
      db.close();
    `;
    const result = runTs(fixture.path, code, true);
    assert.equal(result.status, 0, result.stderr);
    const state = JSON.parse(result.stdout.trim());
    assert.ok(state.hmsUsers > 0);
    assert.ok(state.hmsPatients > 0);
    assert.ok(state.bookingUsers > 0);
  } finally { fixture.cleanup(); }
});

test("first-run CLI creates exactly one administrator with an unpredictable one-time password", () => {
  const fixture = tempDb();
  try {
    const result = spawnSync(process.execPath, [
      "scripts/bootstrap-hms-admin.mjs",
      "--name", "Synthetic First Administrator",
      "--email", "first-admin@example.invalid",
    ], { cwd: process.cwd(), env: childEnv(fixture.path), encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Initial administrator created/);
    const password = result.stdout.match(/Initial password:\s*([A-Za-z0-9_-]{24,})/)?.[1];
    assert.ok(password, "the one-time password must be printed once for the operator");
    const db = new DatabaseSync(fixture.path, { readOnly: true });
    try {
      const users = db.prepare("SELECT id,name,email,role,password_hash FROM hms_users").all() as {
        id: string; name: string; email: string; role: string; password_hash: string;
      }[];
      assert.equal(users.length, 1);
      assert.equal(users[0].name, "Synthetic First Administrator");
      assert.equal(users[0].email, "first-admin@example.invalid");
      assert.equal(users[0].role, "admin");
      assert.equal(bcrypt.compareSync(password, users[0].password_hash), true);
      assert.equal(Number(db.prepare("SELECT COUNT(*) AS n FROM hms_patients").get()!.n), 0);
      assert.equal(Number(db.prepare("SELECT COUNT(*) AS n FROM hms_users WHERE id IN ('usr_admin','usr_arash','usr_evelyn','usr_yusuf','usr_laila','usr_zahra','usr_samir','usr_nadia','usr_reza')").get()!.n), 0);
    } finally { db.close(); }
  } finally { fixture.cleanup(); }
});

test("first-run CLI refuses an existing database containing hospital records without changing it", () => {
  const fixture = tempDb();
  try {
    const db = new DatabaseSync(fixture.path);
    db.exec("CREATE TABLE hms_patients (id TEXT PRIMARY KEY, name TEXT NOT NULL); INSERT INTO hms_patients VALUES ('synthetic-patient','Training fixture');");
    db.close();
    const before = createHash("sha256").update(readFileSync(fixture.path)).digest("hex");
    const result = spawnSync(process.execPath, [
      "scripts/bootstrap-hms-admin.mjs", "--name", "Synthetic Admin", "--email", "recovery@example.invalid",
    ], { cwd: process.cwd(), env: childEnv(fixture.path), encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /existing database|records/i);
    assert.equal(createHash("sha256").update(readFileSync(fixture.path)).digest("hex"), before);
  } finally { fixture.cleanup(); }
});

test("Windows first-install helper provisions a secure administrator instead of copying the public demo database", () => {
  const fixture = tempDb();
  try {
    const env = childEnv(fixture.path);
    env.ASH_BOOTSTRAP_ADMIN_NAME = "Synthetic Installer Administrator";
    env.ASH_BOOTSTRAP_ADMIN_EMAIL = "installer-admin@example.invalid";
    const result = spawnSync(process.execPath, ["scripts/init-next-demo.mjs"], {
      cwd: process.cwd(), env, encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Initial administrator created/);
    assert.equal(existsSync(fixture.path), true);
    const db = new DatabaseSync(fixture.path, { readOnly: true });
    try {
      const admins = db.prepare("SELECT name,email,role FROM hms_users").all() as {name:string;email:string;role:string}[];
      assert.deepEqual(admins, [{
        name: "Synthetic Installer Administrator",
        email: "installer-admin@example.invalid",
        role: "admin",
      }]);
      assert.equal(Number(db.prepare("SELECT COUNT(*) AS n FROM hms_patients").get()!.n), 0);
      assert.equal(Number(db.prepare("SELECT COUNT(*) AS n FROM users").get()!.n), 0);
    } finally { db.close(); }
  } finally { fixture.cleanup(); }
});

test("offline-disc generator cannot ship the public demo DB or shared login credentials", () => {
  const builder = readFileSync(join(process.cwd(), "scripts", "build-disc.mjs"), "utf8");
  const template = readFileSync(join(process.cwd(), "scripts", "bootstrap-hms-admin-disc.template.mjs"), "utf8");

  assert.match(builder, /bootstrap-hms-admin-disc[.]template[.]mjs/);
  assert.match(builder, /JSON[.]stringify\(hmsSchemaSql\)/);
  assert.match(builder, /slotly[.]db\(?:-wal|-shm|-journal\)/);
  assert.doesNotMatch(builder, /copyFileSync\(demoDb/);
  assert.doesNotMatch(builder, /doctor@aybek[.]hospital|mamonaminyar/);
  assert.doesNotMatch(builder, /demoStats/);
  assert.match(template, /DEACTIVATE-DEMO/);
  assert.match(template, /crypto[.]randomBytes\(32\)/);
});
