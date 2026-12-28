import assert from "node:assert/strict";
import test from "node:test";
import { resolveLicenseSecret } from "../../lib/hms/license-secret";

const makeSecret = () =>
  ["0123456789ABCDEF", "0123456789ABCDEF", "0123456789ABCDEF"].join("");

test("uses an explicitly configured secret without reading or writing a local key", () => {
  let generated = false;
  let persisted = false;
  const result = resolveLicenseSecret({
    envSecret: "configured-test-secret",
    storedSecret: null,
    createSecret: () => { generated = true; return makeSecret(); },
    persistSecret: () => { persisted = true; },
  });

  assert.equal(result, "configured-test-secret");
  assert.equal(generated, false);
  assert.equal(persisted, false);
});

test("reuses a previously persisted local secret", () => {
  const existing = makeSecret();
  let generated = false;
  const result = resolveLicenseSecret({
    envSecret: "",
    storedSecret: existing,
    createSecret: () => { generated = true; return makeSecret(); },
    persistSecret: () => assert.fail("an existing secret must not be overwritten"),
  });

  assert.equal(result, existing);
  assert.equal(generated, false);
});

test("persists a new random secret before returning it", () => {
  const generated = makeSecret();
  let persisted = "";
  const result = resolveLicenseSecret({
    envSecret: "",
    storedSecret: null,
    createSecret: () => generated,
    persistSecret: (value) => { persisted = value; return value; },
  });

  assert.equal(persisted, generated);
  assert.equal(result, generated);
});

test("fails closed when the generated signing secret cannot be persisted", () => {
  assert.throws(
    () => resolveLicenseSecret({
      envSecret: "",
      storedSecret: null,
      createSecret: makeSecret,
      persistSecret: () => { throw new Error("read-only test storage"); },
    }),
    /license secret could not be persisted/i,
  );
});
