import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const approvedLegacyLine = 'const LEGACY_SECRET = "aybek-hms::2026::ten-bed-surgical";';

function scanLicenseFile(source) {
  const tempRoot = mkdtempSync(path.join(tmpdir(), "ash-secret-scanner-"));
  try {
    mkdirSync(path.join(tempRoot, "scripts"), { recursive: true });
    mkdirSync(path.join(tempRoot, "lib", "hms"), { recursive: true });
    copyFileSync(
      path.join(repositoryRoot, "scripts", "check-secrets.mjs"),
      path.join(tempRoot, "scripts", "check-secrets.mjs"),
    );
    writeFileSync(path.join(tempRoot, "lib", "hms", "license.ts"), source, "utf8");
    return spawnSync(
      process.execPath,
      ["scripts/check-secrets.mjs", "lib/hms/license.ts"],
      { cwd: tempRoot, encoding: "utf8" },
    );
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
}

test("secret scanner permits only the exact documented legacy compatibility line", () => {
  const result = scanLicenseFile(approvedLegacyLine + "\n");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /clean/i);
});

test("secret scanner still detects another secret in the same license file", () => {
  const injectedSecret = 'const FUTURE_SIGNING_SECRET = "' + "A".repeat(48) + '";';
  const result = scanLicenseFile(approvedLegacyLine + "\n" + injectedSecret + "\n");

  assert.equal(result.status, 1, "the scanner must fail when another credential-like value is present");
  assert.match(result.stderr, /Hard-coded secret value/);
  assert.match(result.stderr, /lib\/hms\/license\.ts/);
});
