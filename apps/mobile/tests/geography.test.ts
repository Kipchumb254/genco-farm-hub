import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { URL } from "node:url";

const kenya = JSON.parse(
  readFileSync(
    new URL("../src/data/kenya-geography.json", import.meta.url),
    "utf8",
  ),
) as Record<string, Record<string, Record<string, string[]>>>;

test("the offline list contains 47 counties, 290 constituencies, and 1450 wards", () => {
  const constituencies = Object.values(kenya).flatMap(Object.values);
  assert.equal(Object.keys(kenya).length, 47);
  assert.equal(constituencies.length, 290);
  const wards = constituencies.flatMap(Object.values);
  assert.equal(wards.length, 1450);
  assert.ok(wards.every((locations) => locations.length > 0));
});

test("Samburu locations belong to the selected constituency and ward", () => {
  assert.deepEqual(Object.keys(kenya.Samburu), [
    "Samburu East",
    "Samburu North",
    "Samburu West",
  ]);
  const east = kenya.Samburu["Samburu East"];
  assert.deepEqual(Object.keys(east), [
    "Wamba East",
    "Wamba North",
    "Wamba West",
    "Waso",
  ]);
  assert.deepEqual(east.Waso, [
    "Archer's Post",
    "Laresoro",
    "Lengusaka",
    "Lerata",
    "Losesia",
    "Ndonyo Wuasin",
    "Sere-Olipi",
  ]);
  assert.equal(Object.hasOwn(kenya.Samburu["Samburu North"], "Waso"), false);
});
