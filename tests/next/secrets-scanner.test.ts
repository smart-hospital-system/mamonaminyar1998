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
  // Split the synthetic value so the repository-wide scanner does not mistake
  // this test fixture itself for a committed credential.
  const syntheticCredential = ["0123456789ABCDEF", "0123456789ABCDEF"].join("");
  const variableName = ["API", "_TOKEN"].join("");
  const fixture = `const ${variableName} = "${syntheticCredential}";\n`;
  const result = scanLicenseFixture(fixture);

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

test("public demo identifier text does not exempt a longer credential value", () => {
  const credentialValue = "mamonaminyar" + "A".repeat(32);
  const fixture = 'const API_TOKEN = "' + credentialValue + '";\n';
  const result = scanLicenseFixture(fixture);

  assert.equal(result.status, 1, "a credential must not be skipped because it contains a public demo identifier");
  assert.match(result.stderr, /Hard-coded secret value/);
});
