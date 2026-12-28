import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const aiRoute = readFileSync(new URL("../../app/api/hms/ai/route.ts", import.meta.url), "utf8");
const consult = readFileSync(new URL("../../app/hms/(workspace)/opd/consult.tsx", import.meta.url), "utf8");

test("the API does not produce dose suggestions until measured patient observations are safely linked", () => {
  assert.match(aiRoute, /case "doses":[\s\S]*?return json\([\s\S]*?,\s*409\s*\)/);
  assert.doesNotMatch(aiRoute, /suggestDoses\s*\(/);
});

test("the OPD consultation never submits hard-coded patient age or weight for a dose suggestion", () => {
  assert.doesNotMatch(consult, /action:\s*"doses"/);
  assert.doesNotMatch(consult, /weight:\s*70/);
  assert.doesNotMatch(consult, /: 30\s*\}\)/);
});

test("the OPD draft helper does not silently insert medicines from generated dose output", () => {
  assert.doesNotMatch(consult, /doses\.result/);
  assert.doesNotMatch(consult, /dosage:\s*d\.dose/);
  assert.doesNotMatch(consult, /instructions:\s*d\.note/);
});
