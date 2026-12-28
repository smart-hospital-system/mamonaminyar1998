import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function scanLicenseFixture(source: string) {
  const root = mkdtempSync(join(tmpdir(), "ash-secret-scan-"));
  try {
    mkdirSync(join(root, "lib", "hms"), { recursive: true });
    writeFileSync(join(root, "lib", "hms", "license.ts"), source, "utf8");
    return spawnSync(
      process.execPath,
      [join(process.cwd(), "scripts", "check-secrets.mjs"), "lib/hms/license.ts"],
      { cwd: root, encoding: "utf8" },
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("secret scanner does not exempt every line in the license module", () => {
  const result = scanLicenseFixture(
    'const API_TOKEN = "0123456789ABCDEF0123456789ABCDEF";\n',
  );

  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /lib\/hms\/license\.ts:1/);
  assert.match(result.stderr, /Hard-coded secret value/);
});

test("short documented legacy compatibility text does not need a file-wide exemption", () => {
  const result = scanLicenseFixture(
    'const LEGACY_SECRET = "aybek-hms::2026::ten-bed-surgical";\n',
  );

  assert.equal(result.status, 0, result.stdout + result.stderr);
});
