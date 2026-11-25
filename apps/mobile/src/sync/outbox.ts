import type * as SQLite from "expo-sqlite";

import type { Operation, Result } from "./types";

export const outboxSchema = `CREATE TABLE IF NOT EXISTS outbox (
        client_id TEXT PRIMARY KEY, type TEXT NOT NULL, payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'pending', errors TEXT
      );`;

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
    "SELECT client_id,type,payload_json FROM outbox WHERE status='pending' ORDER BY rowid LIMIT 50",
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
  if (
    results.length !== queued.size ||
    new Set(results.map((result) => result.client_id)).size !== queued.size ||
    results.some(
      (result) =>
        !queued.has(result.client_id) ||
        (result.status !== "rejected" &&
          !result.errors?.length &&
          (!result.farmer_id || !result.national_id)),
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
