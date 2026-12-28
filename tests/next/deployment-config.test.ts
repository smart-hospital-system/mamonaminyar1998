import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertSafeNetworkBinding, deploymentConfig } from "../../scripts/deploy-config.mjs";

test("fresh deployments bind to loopback by default", () => {
  const config = deploymentConfig("/tmp/ash-hospital", {}, "22.13.0");

  assert.equal(config.host, "127.0.0.1");
});

test("LAN binding remains an explicit administrator choice", () => {
  const config = deploymentConfig(
    "/tmp/ash-hospital",
    { AYBEK_HOST: "192.168.1.20" },
    "22.13.0",
  );

  assert.equal(config.host, "192.168.1.20");
});

test("direct npm dev and start scripts also stay on loopback", () => {
  const pkg = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8"));

  assert.match(pkg.scripts.dev, /-H 127[.]0[.]0[.]1/);
  assert.match(pkg.scripts.start, /-H 127[.]0[.]0[.]1/);
});

function createHospitalDb(rows: Array<{ id: string; active: number }> | null = []) {
  const directory = mkdtempSync(join(tmpdir(), "ash-network-guard-"));
  const file = join(directory, "hospital.sqlite3");
  const db = new DatabaseSync(file);
  if (rows !== null) {
    db.exec("CREATE TABLE hms_users (id TEXT PRIMARY KEY, active INTEGER NOT NULL)");
    const insert = db.prepare("INSERT INTO hms_users (id, active) VALUES (?, ?)");
    for (const row of rows) insert.run(row.id, row.active);
  }
  db.close();
  return { file, cleanup: () => rmSync(directory, { recursive: true, force: true }) };
}

test("LAN binding refuses an active seeded demo account", () => {
  const fixture = createHospitalDb([{ id: "usr_admin", active: 1 }]);
  try {
    assert.throws(
      () => assertSafeNetworkBinding("0.0.0.0", fixture.file),
      /demo account/i,
    );
  } finally {
    fixture.cleanup();
  }
});

test("LAN binding is allowed after every seeded demo account is inactive", () => {
  const ids = ["usr_admin", "usr_arash", "usr_evelyn", "usr_yusuf", "usr_laila", "usr_zahra", "usr_samir", "usr_nadia", "usr_reza"];
  const fixture = createHospitalDb([
    ...ids.map((id) => ({ id, active: 0 })),
    { id: "staff_real_001", active: 1 },
  ]);
  try {
    assert.doesNotThrow(() => assertSafeNetworkBinding("0.0.0.0", fixture.file));
  } finally {
    fixture.cleanup();
  }
});

test("LAN binding fails closed when the database has no hospital user table", () => {
  const fixture = createHospitalDb(null);
  try {
    assert.throws(
      () => assertSafeNetworkBinding("0.0.0.0", fixture.file),
      /hospital user table/i,
    );
  } finally {
    fixture.cleanup();
  }
});

test("loopback binding does not require the LAN demo-account gate", () => {
  assert.doesNotThrow(() => assertSafeNetworkBinding("127.0.0.1", "/missing/demo.sqlite3"));
});
