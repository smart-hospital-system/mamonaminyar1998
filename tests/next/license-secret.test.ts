import assert from "node:assert/strict";
import test from "node:test";
import { resolveLicenseSecret } from "../../lib/hms/license-secret";

const makeSecret = () =>
  ["0123456789ABCDEF", "0123456789ABCDEF", "0123456789ABCDEF"].join("");

test("uses an explicitly configured secret without reading or writing a local key", () => {
  let generated = false;
  let persisted = false;
  const configured = makeSecret();
  const result = resolveLicenseSecret({
    envSecret: configured,
    storedSecret: null,
    createSecret: () => { generated = true; return makeSecret(); },
    persistSecret: () => { persisted = true; return makeSecret(); },
  });

  assert.equal(result, configured);
  assert.equal(generated, false);
  assert.equal(persisted, false);
});

test("rejects a weak configured secret before generating or persisting anything", () => {
  let generated = false;
  assert.throws(
    () => resolveLicenseSecret({
      envSecret: "short",
      storedSecret: null,
      createSecret: () => { generated = true; return makeSecret(); },
      persistSecret: () => assert.fail("a weak configured key must not be stored"),
    }),
    /at least 32 characters/i,
  );
  assert.equal(generated, false);
});

test("rejects a malformed persisted local secret without overwriting it", () => {
  let generated = false;
  assert.throws(
    () => resolveLicenseSecret({
      envSecret: "",
      storedSecret: "damaged",
      createSecret: () => { generated = true; return makeSecret(); },
      persistSecret: () => assert.fail("a corrupt key must not be silently replaced"),
    }),
    /stored license signing secret is invalid/i,
  );
  assert.equal(generated, false);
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
  const canonicalPersisted = ["FEDCBA9876543210", "FEDCBA9876543210", "FEDCBA9876543210"].join("");
  let persisted = "";
  const result = resolveLicenseSecret({
    envSecret: "",
    storedSecret: null,
    createSecret: () => generated,
    persistSecret: (value) => { persisted = value; return canonicalPersisted; },
  });

  assert.equal(persisted, generated);
  assert.equal(result, canonicalPersisted);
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
