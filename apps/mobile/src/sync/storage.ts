import * as SQLite from "expo-sqlite";

import type { Profile } from "../store/auth";
import type { Farmer } from "./types";
import { outboxSchema } from "./outbox";

const settings = SQLite.openDatabaseAsync("genco-settings.db").then(
  async (db) => {
    await db.execAsync(
      "CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
    );
    return db;
  },
);
export async function getSetting(key: string) {
  return (
    (
      await (
        await settings
      ).getFirstAsync<{ value: string }>(
        "SELECT value FROM settings WHERE key = ?",
        key,
      )
    )?.value ?? null
  );
}
export async function setSetting(key: string, value: string | null) {
  const db = await settings;
  if (value === null)
    await db.runAsync("DELETE FROM settings WHERE key = ?", key);
  else
    await db.runAsync(
      "INSERT OR REPLACE INTO settings VALUES (?, ?)",
      key,
      value,
    );
}

export function profileScope(profile: Profile) {
  return [
    profile.id,
    profile.role,
    ...profile.programmes.map(({ id }) => id).sort((a, b) => a - b),
  ].join("-");
}

const databases = new Map<string, Promise<SQLite.SQLiteDatabase>>();
export function storage(profile: Profile) {
  const scope = profileScope(profile);
  if (!databases.has(scope))
    databases.set(
      scope,
      SQLite.openDatabaseAsync(`genco-${scope}.db`).then(async (db) => {
        await db.execAsync(`
      PRAGMA journal_mode = WAL;
      ${outboxSchema}
      CREATE TABLE IF NOT EXISTS farmers_cache (
        farmer_id INTEGER PRIMARY KEY, national_id TEXT NOT NULL,
        name TEXT, phone TEXT, updated_at TEXT
      );
      CREATE INDEX IF NOT EXISTS farmers_national_id ON farmers_cache(national_id);
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
        return db;
      }),
    );
  return databases.get(scope)!;
}

export async function findFarmer(db: SQLite.SQLiteDatabase, value: string) {
  const normalized = value.replace(/\s/g, "").toUpperCase();
  return db.getFirstAsync<Farmer>(
    "SELECT farmer_id AS id, national_id, name, phone, updated_at FROM farmers_cache WHERE national_id = ?",
    normalized,
  );
}
