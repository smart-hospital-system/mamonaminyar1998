import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "ash-explicit-demo-seed-"));
let db: DatabaseSync;
const originalNodeEnv = process.env.NODE_ENV;
let hmsReady: () => DatabaseSync;
let resetHmsData: () => number;
let saveSettings: (section: string, values: Record<string, unknown>) => unknown;
let isUnsafeDefaultDemoCredential: (user: { id: string }) => boolean;

before(async () => {
  // All database operations are isolated from the tracked demo and user databases.
  Reflect.set(process.env, "NODE_ENV", "test");
  process.env.SLOTLY_DB_PATH = path.join(directory, "synthetic-only.db");
  process.env.SLOTLY_SKIP_SEED = "1";
  delete process.env.AYBEK_ENABLE_DEMO_SEED;

  const dbModule = await import("../../lib/hms/db");
  const authModule = await import("../../lib/hms/auth");
  db = dbModule.hmsDb();
  hmsReady = dbModule.hmsReady;
  resetHmsData = dbModule.resetHmsData;
  saveSettings = dbModule.saveSettings;
  isUnsafeDefaultDemoCredential = authModule.isUnsafeDefaultDemoCredential;
});

after(() => {
  const runtime = globalThis as typeof globalThis & { __slotlyDb?: { close: () => void } };
  runtime.__slotlyDb?.close();
  delete runtime.__slotlyDb;
  fs.rmSync(directory, { recursive: true, force: true });
  delete process.env.SLOTLY_DB_PATH;
  delete process.env.SLOTLY_SKIP_SEED;
  delete process.env.AYBEK_ENABLE_DEMO_SEED;
  delete process.env.AYBEK_ENABLE_DEMO_ACTIONS;
  if (originalNodeEnv === undefined) Reflect.deleteProperty(process.env, "NODE_ENV");
  else Reflect.set(process.env, "NODE_ENV", originalNodeEnv);
});

test("an empty hospital database refuses implicit demo users and patient records", () => {
  assert.throws(() => hmsReady(), /demo seeding is disabled/i);
  const oldNodeEnv = process.env.NODE_ENV;
  Reflect.set(process.env, "NODE_ENV", "production");
  process.env.AYBEK_ENABLE_DEMO_SEED = "1";
  assert.throws(() => hmsReady(), /disabled in production/i);
  if (oldNodeEnv === undefined) Reflect.deleteProperty(process.env, "NODE_ENV");
  else Reflect.set(process.env, "NODE_ENV", oldNodeEnv);
  delete process.env.AYBEK_ENABLE_DEMO_SEED;
  assert.equal(Number(db.prepare("SELECT COUNT(*) AS n FROM hms_users").get()!.n), 0);
  assert.equal(Number(db.prepare("SELECT COUNT(*) AS n FROM hms_patients").get()!.n), 0);
});

test("demo seeding requires an explicit opt-in and marks the database as demo-only", () => {
  process.env.AYBEK_ENABLE_DEMO_SEED = "1";
  hmsReady();

  assert.ok(Number(db.prepare("SELECT COUNT(*) AS n FROM hms_users").get()!.n) > 0);
  const marker = db.prepare("SELECT value FROM hms_settings WHERE section='deployment'").get() as { value?: string } | undefined;
  assert.equal(JSON.parse(marker?.value ?? "{}").mode, "demo");

  const demoAdmin = db.prepare("SELECT id FROM hms_users WHERE id='usr_admin'").get() as { id: string };
  assert.equal(isUnsafeDefaultDemoCredential(demoAdmin), false, "explicitly marked demo credentials remain available only in the demo database");
});

test("published demo credentials and destructive reset are blocked on production/unclassified databases", () => {
  const demoAdmin = db.prepare("SELECT id, password_hash FROM hms_users WHERE id='usr_admin'").get() as { id: string; password_hash: string };
  assert.equal(isUnsafeDefaultDemoCredential(demoAdmin), false);

  const patientCount = Number(db.prepare("SELECT COUNT(*) AS n FROM hms_patients").get()!.n);
  const marker = db.prepare("SELECT value FROM hms_settings WHERE section='deployment'").get() as { value: string };
  const deployment = JSON.parse(marker.value) as Record<string, unknown>;
  db.prepare("UPDATE hms_settings SET value=?, updated_at=? WHERE section='deployment'")
    .run(JSON.stringify({ ...deployment, mode: "production" }), new Date().toISOString());
  assert.equal(isUnsafeDefaultDemoCredential(demoAdmin), true);
  db.prepare("UPDATE hms_users SET password_hash='changed-after-seed' WHERE id=?").run(demoAdmin.id);
  assert.equal(isUnsafeDefaultDemoCredential(demoAdmin), true, "changing a seeded demo password must not promote the demo identity");
  assert.throws(
    () => saveSettings("deployment", { mode: "demo" }),
    /cannot be changed through the settings API/i,
  );

  process.env.AYBEK_ENABLE_DEMO_ACTIONS = "1";
  assert.throws(() => resetHmsData(), /only for an explicitly marked demo database/i);
  assert.equal(Number(db.prepare("SELECT COUNT(*) AS n FROM hms_users").get()!.n), 9);
  assert.equal(Number(db.prepare("SELECT COUNT(*) AS n FROM hms_patients").get()!.n), patientCount);
});
