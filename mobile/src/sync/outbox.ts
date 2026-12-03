import type * as SQLite from "expo-sqlite";

import type { Operation, Result } from "./types";

export const outboxSchema = `CREATE TABLE IF NOT EXISTS outbox (
        client_id TEXT PRIMARY KEY, type TEXT NOT NULL, payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'pending', errors TEXT
      );
      CREATE TABLE IF NOT EXISTS sync_activity (type TEXT PRIMARY KEY, last_used TEXT NOT NULL);
      CREATE TRIGGER IF NOT EXISTS track_outbox_activity AFTER INSERT ON outbox
      BEGIN
        INSERT INTO sync_activity (type,last_used) VALUES (NEW.type,NEW.created_at)
        ON CONFLICT(type) DO UPDATE SET last_used=excluded.last_used;
      END;`;

export async function enqueue(
  db: SQLite.SQLiteDatabase,
  type: Operation["type"],
  payload: Operation["payload"],
  clientId: string,
) {
  await db.runAsync(
    "INSERT INTO outbox(client_id,type,payload_json,created_at) VALUES (?,?,?,?)",
    clientId,
    type,
    JSON.stringify(payload),
    new Date().toISOString(),
  );
  return clientId;
}

export async function batch(db: SQLite.SQLiteDatabase): Promise<Operation[]> {
  const rows = await db.getAllAsync<{
    client_id: string;
    type: Operation["type"];
    payload_json: string;
  }>(
    `WITH head AS (
      SELECT rowid,type FROM outbox WHERE status='pending' ORDER BY rowid LIMIT 50
    ), boundary AS (
      SELECT MIN(rowid) AS first_row, MIN(CASE WHEN type='fuel.create' THEN rowid END) AS fuel_row FROM head
    )
    SELECT client_id,outbox.type,payload_json FROM outbox JOIN head ON outbox.rowid=head.rowid CROSS JOIN boundary
    WHERE fuel_row IS NULL OR head.rowid < fuel_row OR (head.rowid=fuel_row AND head.rowid=first_row)
    ORDER BY outbox.rowid`,
  );
  return rows.map(({ client_id, type, payload_json }) => ({
    client_id,
    type,
    payload: JSON.parse(payload_json),
  }));
}

export async function applyResults(
  db: SQLite.SQLiteDatabase,
  operations: Operation[],
  results: Result[],
) {
  const queued = new Map(
    operations.map((operation) => [operation.client_id, operation]),
  );
  function missingRecord(result: Result) {
    switch (queued.get(result.client_id)?.type) {
      case "fodder.enroll":
        return !result.group_id;
      case "fuel.create":
      case "per_diem.create":
        return !result.requisition_id;
      case "training.create":
        return !result.training_id;
      case "fodder.update":
        return !result.update_request_id;
      case "farmer.update":
        return !result.update_request_id &&
          !(result.status === "duplicate_replay" && result.farmer_id && result.national_id);
      default:
        return !result.farmer_id || !result.national_id;
    }
  }
  if (
    results.length !== queued.size ||
    new Set(results.map((result) => result.client_id)).size !== queued.size ||
    results.some(
      (result) =>
        !queued.has(result.client_id) ||
        (result.status !== "rejected" &&
          !result.errors?.length &&
          missingRecord(result)),
    )
  ) {
    throw new Error("Invalid sync results.");
  }
  await db.withExclusiveTransactionAsync(async (tx) => {
    for (const result of results) {
      const operation = queued.get(result.client_id);
      if (!operation) continue;
      if (result.status === "rejected" || result.errors?.length) {
        await tx.runAsync(
          "UPDATE outbox SET status='failed',errors=? WHERE client_id=?",
          JSON.stringify(result.errors ?? ["Operation rejected."]),
          result.client_id,
        );
      } else if (
        operation.type === "farmer.update" ||
        operation.type === "fodder.update" ||
        operation.type === "fodder.enroll" ||
        operation.type === "training.create" ||
        operation.type === "per_diem.create" ||
        operation.type === "fuel.create"
      ) {
        await tx.runAsync(
          "DELETE FROM outbox WHERE client_id=?",
          result.client_id,
        );
      } else if (result.farmer_id && result.national_id) {
        await tx.runAsync(
          "INSERT INTO farmers_cache(farmer_id,national_id) VALUES (?,?) ON CONFLICT(farmer_id) DO UPDATE SET national_id=excluded.national_id",
          result.farmer_id,
          result.national_id,
        );
        const pending = await tx.getAllAsync<{
          client_id: string;
          payload_json: string;
        }>(
          "SELECT client_id,payload_json FROM outbox WHERE status='pending' AND type='offtake.create' AND json_extract(payload_json,'$.farmer_ref.client_id')=?",
          result.client_id,
        );
        for (const row of pending) {
          const payload = JSON.parse(row.payload_json);
          payload.farmer_ref = { national_id: result.national_id };
          await tx.runAsync(
            "UPDATE outbox SET payload_json=? WHERE client_id=?",
            JSON.stringify(payload),
            row.client_id,
          );
        }
        await tx.runAsync(
          "DELETE FROM outbox WHERE client_id=?",
          result.client_id,
        );
      }
    }
  });
}
