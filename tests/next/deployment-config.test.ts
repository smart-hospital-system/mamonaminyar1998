import test from "node:test";
import assert from "node:assert/strict";
import { deploymentConfig } from "../../scripts/deploy-config.mjs";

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
