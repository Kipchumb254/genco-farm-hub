import assert from "node:assert/strict";
import { test } from "node:test";
import { costInCents, tripDays } from "../src/lib/per-diem.ts";

test("per diem includes both trip dates and handles month boundaries", () => {
  assert.deepEqual(tripDays("2026-12-02", "2026-12-03"), [
    "2026-12-02",
    "2026-12-03",
  ]);
  assert.deepEqual(tripDays("2028-02-28", "2028-03-01"), [
    "2028-02-28",
    "2028-02-29",
    "2028-03-01",
  ]);
  assert.deepEqual(tripDays("2026-12-03", "2026-12-02"), []);
  assert.deepEqual(tripDays("2026-02-30", "2026-03-02"), []);
  assert.equal(costInCents("750.50") + costInCents("2500"), 325050);
  assert.equal(costInCents("1.001"), 0);
});
