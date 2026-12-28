import assert from "node:assert/strict";
import test from "node:test";
import { canAskIntent, getAskIntent, answer, suggestions } from "../../lib/hms/ask";

test("Ask Aybek classifies each sensitive question into a governed resource", () => {
  assert.equal(getAskIntent("revenue today"), "revenue");
  assert.equal(getAskIntent("unpaid invoices"), "unpaid");
  assert.equal(getAskIntent("low stock medicines"), "stock");
  assert.equal(getAskIntent("pending laboratory results"), "lab");
  assert.equal(getAskIntent("bed occupancy"), "beds");
  assert.equal(getAskIntent("surgery today"), "surgery");
  assert.equal(getAskIntent("diagnoses"), "diagnoses");
  assert.equal(getAskIntent("no show risk"), "risk");
  assert.equal(getAskIntent("appointments today"), "appointments");
  assert.equal(getAskIntent("critical alerts"), "alerts");
  assert.equal(getAskIntent("patient register"), "patients");
  assert.equal(getAskIntent("most prescribed drugs"), "drugs");
  assert.equal(getAskIntent(""), "summary");
});

test("Ask Aybek resource access follows the matching department policy", () => {
  assert.equal(canAskIntent("reception", "revenue"), true);
  assert.equal(canAskIntent("reception", "lab"), false);
  assert.equal(canAskIntent("lab", "lab"), true);
  assert.equal(canAskIntent("lab", "stock"), false);
  assert.equal(canAskIntent("pharmacist", "stock"), true);
  assert.equal(canAskIntent("pharmacist", "unpaid"), false);
  assert.equal(canAskIntent("nurse", "beds"), true);
  assert.equal(canAskIntent("radiology", "beds"), false);
  assert.equal(canAskIntent("doctor", "summary"), true);
  assert.equal(canAskIntent("reception", "summary"), false);
});

test("unauthorized Ask queries return a denial before reading departmental data", () => {
  const result = answer("revenue today", "en", "lab");
  assert.equal(result.intent, "access_denied");
  assert.match(result.detail, /role/i);
});

test("Ask suggestions are filtered to the signed-in role", () => {
  const reception = suggestions("en", "reception");
  assert.ok(reception.some((item) => item.q === "revenue today"));
  assert.ok(!reception.some((item) => item.q === "pending lab"));
  assert.ok(!reception.some((item) => item.q === "low stock"));
  const lab = suggestions("en", "lab");
  assert.ok(lab.some((item) => item.q === "pending lab"));
  assert.ok(!lab.some((item) => item.q === "revenue today"));
});
