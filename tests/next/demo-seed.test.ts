import assert from "node:assert/strict";
import test, { after } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// All database operations are isolated from the tracked demo and any user database.
const directory = fs.mkdtempSync(path.join(os.tmpdir(), "ash-explicit-demo-seed-"));
process.env.SLOTLY_DB_PATH = path.join(directory, "synthetic-only.db");
process.env.SLOTLY_SKIP_SEED = "1";
delete process.env.AYBEK_ENABLE_DEMO_SEED;

const { getSection, hmsDb, hmsReady, resetHmsData, saveSettings } = await import("../../lib/hms/db");
const { isUnsafeDefaultDemoCredential } = await import("../../lib/hms/auth");
const db = hmsDb();

after(() => {
  const runtime = globalThis as typeof globalThis & { __slotlyDb?: { close: () => void } };
  runtime.__slotlyDb?.close();
  delete runtime.__slotlyDb;
  fs.rmSync(directory, { recursive: true, force: true });
  delete process.env.SLOTLY_DB_PATH;
  delete process.env.SLOTLY_SKIP_SEED;
  delete process.env.AYBEK_ENABLE_DEMO_SEED;
});

test("an empty hospital database refuses implicit demo users and patient records", () => {
  assert.throws(
    () => hmsReady(),
    /demo seeding is disabled/i,
  );
  assert.equal(Number(db.prepare("SELECT COUNT(*) AS n FROM hms_users").get()!.n), 0);
  assert.equal(Number(db.prepare("SELECT COUNT(*) AS n FROM hms_patients").get()!.n), 0);
});

test("demo seeding requires an explicit opt-in and marks the database as demo-only", () => {
  process.env.AYBEK_ENABLE_DEMO_SEED = "1";
  hmsReady();

  assert.ok(Number(db.prepare("SELECT COUNT(*) AS n FROM hms_users").get()!.n) > 0);
  const marker = db.prepare("SELECT value FROM hms_settings WHERE section = 'deployment'").get() as { value?: string } | undefined;
  assert.equal(JSON.parse(marker?.value ?? "{}").mode, "demo");

  const demoAdmin = db.prepare("SELECT id, password_hash FROM hms_users WHERE id='usr_admin'").get() as { id: string; password_hash: string };
  assert.equal(isUnsafeDefaultDemoCredential(demoAdmin), false, "explicitly marked demo credentials remain available only in the demo database");
});

test("published demo credentials and destructive reset are blocked on production/unclassified databases", () => {
  const demoAdmin = db.prepare("SELECT id, password_hash FROM hms_users WHERE id='usr_admin'").get() as { id: string; password_hash: string };
  saveSettings("deployment", { mode: "production" });
  assert.equal(isUnsafeDefaultDemoCredential(demoAdmin), true);

  const patientCount = Number(db.prepare("SELECT COUNT(*) AS n FROM hms_patients").get()!.n);
  const marker = db.prepare("SELECT value FROM hms_settings WHERE section='deployment'").get() as { value: string };
  const deployment = JSON.parse(marker.value) as Record<string, unknown>;
  db.prepare("UPDATE hms_settings SET value=?, updated_at=? WHERE section='deployment'")
    .run(JSON.stringify({ ...deployment, mode: "production" }), new Date().toISOString());
  assert.throws(
    () => saveSettings("deployment", { mode: "demo" }),
    /cannot be changed through the settings API/i,
  );

  process.env.AYBEK_ENABLE_DEMO_ACTIONS = "1";
  assert.throws(
    () => resetHmsData(),
    /only for an explicitly marked demo database/i,
  );
  assert.equal(Number(db.prepare("SELECT COUNT(*) AS n FROM hms_users").get()!.n), 9);
  assert.equal(Number(db.prepare("SELECT COUNT(*) AS n FROM hms_patients").get()!.n), patientCount);
  db.prepare("UPDATE hms_settings SET value=?, updated_at=? WHERE section='deployment'")
    .run(JSON.stringify({ ...deployment, mode: "demo" }), new Date().toISOString());
  delete process.env.AYBEK_ENABLE_DEMO_ACTIONS;
});
