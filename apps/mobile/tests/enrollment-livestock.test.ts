import assert from "node:assert/strict";
import { test } from "node:test";
import { formatNairobiTime, nairobiDate } from "../src/lib/nairobi-time.ts";

import {
  censusMismatch,
  goatCounts,
  livestockError,
} from "../src/lib/enrollment-livestock.ts";

import {
  enrollmentStepError,
  ownershipFields,
} from "../src/lib/enrollment-validation.ts";

test("enrollment requires farmer details and a name for groups", () => {
  const date = "2026-11-26";
  const form = {
    date,
    name: "Martin Km",
    gender: "Male",
    age: "35",
    householdRole: "Household Head",
    registeringAs: "Women-only group",
    nationalId: "0",
    phone: "0",
  };
  assert.match(enrollmentStepError(0, { ...form, age: "" }, date), /age/);
  assert.match(enrollmentStepError(0, form, date), /group name/);
  assert.equal(
    enrollmentStepError(0, { ...form, groupName: "Group A" }, date),
    "",
  );
});

test("enrollment requires explicit counts, applicable health dates, and ownership answers", () => {
  const date = "2026-11-26";
  const form = {
    maleGoats: "0",
    femaleGoats: "0",
    age1to4: "0",
    age5to8: "0",
    age8plus: "0",
    sheep: "0",
    cattle: "0",
    vaccinated: "No",
    dewormed: "Yes",
  };
  assert.match(
    enrollmentStepError(1, { ...form, cattle: "" }, date),
    /total cattle/,
  );
  assert.match(enrollmentStepError(1, form, date), /deworming date/);
  assert.equal(
    enrollmentStepError(1, { ...form, dewormingDate: date }, date),
    "",
  );
  assert.equal(enrollmentStepError(1, { ...form, dewormed: "No" }, date), "");
  const ownership = Object.fromEntries(
    ownershipFields.map(([key, , , choices]) => [key, choices[0]]),
  );
  assert.match(
    enrollmentStepError(2, { ...ownership, trainingInterest: "" }, date),
    /training/,
  );
  assert.equal(enrollmentStepError(2, ownership, date), "");
});

test("goat age counts must equal male plus female goats", () => {
  const goats = {
    maleGoats: "4",
    femaleGoats: "4",
    age1to4: "1",
    age5to8: "2",
    age8plus: "7",
  };
  assert.deepEqual(goatCounts(goats), { census: 8, distributed: 10 });
  assert.equal(livestockError(goats, "2026-11-26"), censusMismatch);
  assert.equal(livestockError({ ...goats, age8plus: "5" }, "2026-11-26"), "");
});

test("vaccinated goats need selected vaccines and a nonfuture vaccination date", () => {
  const vaccinated = { vaccinated: "Yes" };
  assert.match(livestockError(vaccinated, "2026-11-26"), /vaccines/);
  assert.match(
    livestockError(
      { ...vaccinated, vaccines: "PPR,CCPP", vaccinationDate: "2026-11-27" },
      "2026-11-26",
    ),
    /date/,
  );
  assert.equal(
    livestockError(
      { ...vaccinated, vaccines: "PPR,CCPP", vaccinationDate: "2026-11-26" },
      "2026-11-26",
    ),
    "",
  );
  assert.equal(livestockError({ vaccinated: "No" }, "2026-11-26"), "");
});

test("registration uses Nairobi date and time even across UTC midnight", () => {
  const instant = new Date("2026-11-26T22:05:00Z");
  assert.equal(nairobiDate(instant), "2026-11-27");
  assert.match(formatNairobiTime(instant, "Kirinyaga"), /27 Nov 2026.*01:05, Kirinyaga/);
});
