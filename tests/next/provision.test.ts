import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "ash-owner-provision-test-"));
let db: DatabaseSync;
const originalNodeEnv = process.env.NODE_ENV;
let provisionHmsOwner: (db: DatabaseSync, input: { name: string; email: string; password: string }) => { id: string; name: string; email: string; role: "admin" };

before(async () => {
  // Provisioning tests use only a temporary SQLite file.
  Reflect.set(process.env, "NODE_ENV", "test");
  process.env.SLOTLY_DB_PATH = path.join(directory, "new-hospital.sqlite3");
  process.env.SLOTLY_SKIP_SEED = "1";
  delete process.env.AYBEK_ENABLE_DEMO_SEED;
  if (originalNodeEnv === undefined) Reflect.deleteProperty(process.env, "NODE_ENV");
  else Reflect.set(process.env, "NODE_ENV", originalNodeEnv);

  const dbModule = await import("../../lib/hms/db");
  const provisionModule = await import("../../lib/hms/provision");
  db = dbModule.hmsDb();
  provisionHmsOwner = provisionModule.provisionHmsOwner;
});

after(() => {
  const runtime = globalThis as typeof globalThis & { __slotlyDb?: { close: () => void } };
  runtime.__slotlyDb?.close();
  delete runtime.__slotlyDb;
  fs.rmSync(directory, { recursive: true, force: true });
  delete process.env.SLOTLY_DB_PATH;
  delete process.env.SLOTLY_SKIP_SEED;
  delete process.env.AYBEK_ENABLE_DEMO_SEED;
});

test("first-run provisioning creates one admin and no demo patients or operational records", () => {
  const owner = provisionHmsOwner(db, {
    name: "Synthetic Owner",
    email: "owner@example.invalid",
    password: "Orchid!River#7402",
  });

  assert.equal(owner.role, "admin");
  assert.equal(owner.email, "owner@example.invalid");
  assert.equal(Number(db.prepare("SELECT COUNT(*) AS n FROM hms_users").get()!.n), 1);
  assert.equal(Number(db.prepare("SELECT COUNT(*) AS n FROM hms_patients").get()!.n), 0);
  assert.equal(Number(db.prepare("SELECT COUNT(*) AS n FROM hms_prescriptions").get()!.n), 0);
  assert.equal(Number(db.prepare("SELECT COUNT(*) AS n FROM hms_medicines").get()!.n), 0);

  const deployment = db.prepare("SELECT value FROM hms_settings WHERE section='deployment'").get() as { value: string };
  assert.equal(JSON.parse(deployment.value).mode, "production");
  assert.equal(JSON.parse(deployment.value).demo_seed_enabled, false);

  const audit = db.prepare("SELECT action, entity_id FROM hms_audit ORDER BY created_at DESC LIMIT 1").get() as { action: string; entity_id: string };
  assert.equal(audit.action, "initial_owner_provisioned");
  assert.equal(audit.entity_id, owner.id);
});

test("provisioning refuses to replace or merge into an occupied hospital database", () => {
  const before = JSON.stringify(db.prepare("SELECT * FROM hms_users ORDER BY id").all());
  assert.throws(
    () => provisionHmsOwner(db, {
      name: "Second Owner",
      email: "second@example.invalid",
      password: "Orchid!River#7402",
    }),
    /new, empty hospital database/i,
  );
  assert.equal(JSON.stringify(db.prepare("SELECT * FROM hms_users ORDER BY id").all()), before);
  assert.equal(Number(db.prepare("SELECT COUNT(*) AS n FROM hms_users").get()!.n), 1);
});

test("provisioning rejects weak administrator passwords without database changes", () => {
  const beforeUsers = Number(db.prepare("SELECT COUNT(*) AS n FROM hms_users").get()!.n);
  assert.throws(
    () => provisionHmsOwner(db, {
      name: "Another Owner",
      email: "another@example.invalid",
      password: "weak",
    }),
    /password-strength policy/i,
  );
  assert.equal(Number(db.prepare("SELECT COUNT(*) AS n FROM hms_users").get()!.n), beforeUsers);
});
