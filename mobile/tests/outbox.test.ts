import assert from "node:assert/strict";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { test } from "node:test";
import type { SQLiteDatabase } from "expo-sqlite";

import {
  applyResults,
  batch,
  enqueue,
  outboxSchema,
} from "../src/sync/outbox.ts";

function database() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(outboxSchema);
  sqlite.exec(
    "CREATE TABLE farmers_cache (farmer_id INTEGER PRIMARY KEY, national_id TEXT NOT NULL)",
  );
  const db = {
    async runAsync(sql: string, ...args: SQLInputValue[]) {
      return sqlite.prepare(sql).run(...args);
    },
    async getAllAsync(sql: string, ...args: SQLInputValue[]) {
      return sqlite.prepare(sql).all(...args);
    },
    async withExclusiveTransactionAsync(
      action: (tx: unknown) => Promise<void>,
    ) {
      sqlite.exec("BEGIN");
      try {
        await action(db);
        sqlite.exec("COMMIT");
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  } as unknown as SQLiteDatabase;
  return { db, sqlite };
}

test("batches use FIFO order and cap the outbox at 50 operations per request", async () => {
  const { db, sqlite } = database();
  for (let index = 0; index < 52; index++) {
    await enqueue(db, "farmer.upsert", { name: "Fake Farmer" }, String(index));
  }
  const rows = await batch(db);
  assert.deepEqual(
    rows.map(({ client_id }) => client_id),
    Array.from({ length: 50 }, (_, i) => String(i)),
  );
  sqlite.close();
});

test("replays update the farmer cache and failed operations retain errors", async () => {
  const { db, sqlite } = database();
  await enqueue(db, "farmer.upsert", { name: "Fake Farmer" }, "first");
  await enqueue(
    db,
    "offtake.create",
    { farmer_ref: { client_id: "first" } },
    "second",
  );
  const [farmer, offtake] = await batch(db);
  await applyResults(
    db,
    [farmer],
    [
      {
        client_id: "first",
        status: "duplicate_replay",
        farmer_id: 1,
        national_id: "GEN-ABC234",
      },
    ],
  );
  const pending = await batch(db);
  assert.deepEqual(pending[0].payload.farmer_ref, {
    national_id: "GEN-ABC234",
  });
  assert.equal(
    sqlite.prepare("SELECT national_id FROM farmers_cache").get()?.national_id,
    "GEN-ABC234",
  );
  await applyResults(
    db,
    [offtake],
    [{ client_id: "second", status: "rejected", errors: ["Fake failure"] }],
  );
  assert.deepEqual(await batch(db), []);
  assert.equal(
    sqlite.prepare("SELECT errors FROM outbox").get()?.errors,
    '["Fake failure"]',
  );
  sqlite.close();
});

test("a replayed fodder group clears its outbox entry without a farmer ID", async () => {
  const { db, sqlite } = database();
  await enqueue(db, "fodder.enroll", { name: "Fictional Group" }, "group");
  const operations = await batch(db);
  await applyResults(db, operations, [
    { client_id: "group", status: "duplicate_replay", group_id: 7 },
  ]);
  assert.deepEqual(await batch(db), []);
  assert.equal(
    sqlite.prepare("SELECT COUNT(*) AS total FROM farmers_cache").get()?.total,
    0,
  );
  sqlite.close();
});
test("a synced training clears its outbox entry without a farmer ID", async () => {
  const { db, sqlite } = database();
  await enqueue(
    db,
    "training.create",
    { topic: "Pasture management" },
    "training",
  );
  const operations = await batch(db);
  await applyResults(db, operations, [
    { client_id: "training", status: "created", training_id: 3 },
  ]);
  assert.deepEqual(await batch(db), []);
  sqlite.close();
});

test("a farmer update request clears the outbox without changing the farmer cache", async () => {
  const { db, sqlite } = database();
  await enqueue(db, "farmer.update", { national_id: "00004321" }, "update");
  await applyResults(db, await batch(db), [
    { client_id: "update", status: "created", farmer_id: 4, update_request_id: 7 },
  ]);
  assert.deepEqual(await batch(db), []);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS total FROM farmers_cache").get()?.total, 0);
  sqlite.close();
});

test("large fuel attachments are sent alone without changing outbox order", async () => {
  const { db, sqlite } = database();
  await enqueue(db, "per_diem.create", {}, "before");
  await enqueue(db, "fuel.create", { receipt: "test" }, "fuel");
  await enqueue(db, "per_diem.create", {}, "after");
  const before = await batch(db);
  assert.deepEqual(
    before.map((operation) => operation.client_id),
    ["before"],
  );
  await applyResults(db, before, [
    { client_id: "before", status: "created", requisition_id: 1 },
  ]);
  const attachment = await batch(db);
  assert.deepEqual(
    attachment.map((operation) => operation.client_id),
    ["fuel"],
  );
  await applyResults(db, attachment, [
    { client_id: "fuel", status: "created", requisition_id: 2 },
  ]);
  assert.deepEqual(
    (await batch(db)).map((operation) => operation.client_id),
    ["after"],
  );
  sqlite.close();
});
