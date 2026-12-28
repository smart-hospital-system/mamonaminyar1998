import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deploymentConfig } from "../../scripts/deploy-config.mjs";

test("fresh deployments bind to loopback by default", () => {
  const config = deploymentConfig("/tmp/ash-hospital", {}, "22.13.0");

  assert.equal(config.host, "127.0.0.1");
});

test("explicit loopback binding remains allowed", () => {
  for (const host of ["127.0.0.1", "::1", "localhost"]) {
    const config = deploymentConfig(
      "/tmp/ash-hospital",
      { AYBEK_HOST: host },
      "22.13.0",
    );

    assert.equal(config.host, host);
  }
});

test("direct non-loopback binding is refused even when explicitly configured", () => {
  assert.throws(
    () => deploymentConfig(
      "/tmp/ash-hospital",
      { AYBEK_HOST: "192.168.1.20" },
      "22.13.0",
    ),
    /TLS reverse proxy/i,
  );
});

test("direct npm dev and start scripts also stay on loopback", () => {
  const pkg = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8"));

  assert.match(pkg.scripts.dev, /-H 127[.]0[.]0[.]1/);
  assert.match(pkg.scripts.start, /-H 127[.]0[.]0[.]1/);
});

test("Windows release-disc launcher also binds the standalone server to loopback", () => {
  const script = readFileSync(join(process.cwd(), "scripts", "build-disc.mjs"), "utf8");

  assert.match(script, /set HOSTNAME=127[.]0[.]0[.]1/);
  assert.doesNotMatch(script, /set HOSTNAME=0[.]0[.]0[.]0/);
});
