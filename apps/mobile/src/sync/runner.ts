import * as Crypto from "expo-crypto";
import { create } from "zustand";

import { api, jsonPost } from "../api/client";
import { auth, type Profile } from "../store/auth";
import { backoff } from "./backoff";
import { applyResults, batch, enqueue } from "./outbox";
import { getSetting, profileScope, setSetting, storage } from "./storage";
import type { Delta, Operation, Result } from "./types";

export const status = create<{
  online: boolean;
  pending: number;
  failed: number;
  errors: string[];
  saveData: boolean;
  socket: "offline" | "connecting" | "connected" | "retrying";
}>(() => ({
  online: false,
  pending: 0,
  failed: 0,
  errors: [],
  saveData: true,
  socket: "offline",
}));

let active = false;
let running = false;
let requested = false;
let failures = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

function isCurrent(profile: Profile) {
  const current = auth.getState().profile;
  return (
    !!current &&
    profileScope(current) === profileScope(profile) &&
    active &&
    status.getState().online
  );
}

export async function pullFarmers(profile: Profile) {
  const db = await storage(profile);
  const since = (
    await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM settings WHERE key='farmer_watermark'",
    )
  )?.value;
  let cursor: string | null = null;
  do {
    if (!isCurrent(profile)) return;
    const params = new URLSearchParams();
    if (since) params.set("updated_since", since);
    if (cursor) params.set("cursor", cursor);
    const page: Delta = await api<Delta>(`/api/v1/farmers/?${params}`);
    if (!isCurrent(profile)) return;
    await db.withExclusiveTransactionAsync(async (tx) => {
      for (const id of page.deleted_ids)
        await tx.runAsync("DELETE FROM farmers_cache WHERE farmer_id=?", id);
      for (const row of page.results)
        await tx.runAsync(
          "INSERT OR REPLACE INTO farmers_cache(farmer_id,national_id,name,phone,updated_at) VALUES (?,?,?,?,?)",
          row.id,
          row.national_id,
          row.name,
          row.phone,
          row.updated_at,
        );
      if (!page.next_cursor)
        await tx.runAsync(
          "INSERT OR REPLACE INTO settings VALUES ('farmer_watermark',?)",
          page.server_time,
        );
    });
    cursor = page.next_cursor;
  } while (cursor);
}

async function refreshCounts(profile: Profile) {
  const db = await storage(profile);
  const rows = await db.getAllAsync<{ status: string; total: number }>(
    "SELECT status,COUNT(*) AS total FROM outbox GROUP BY status",
  );
  const failures = await db.getAllAsync<{ errors: string }>(
    "SELECT errors FROM outbox WHERE status='failed' ORDER BY rowid DESC LIMIT 5",
  );
  if (
    auth.getState().profile &&
    profileScope(auth.getState().profile!) === profileScope(profile)
  ) {
    status.setState({
      pending: rows.find((row) => row.status === "pending")?.total ?? 0,
      failed: rows.find((row) => row.status === "failed")?.total ?? 0,
      errors: failures.flatMap((row) => JSON.parse(row.errors) as string[]),
    });
  }
}

export function setAvailability(online: boolean, foreground: boolean) {
  active = foreground;
  status.setState({ online });
  if (active && online) requestSync();
  else clearTimeout(timer);
}

export async function saveOperation(
  profile: Profile,
  type: Operation["type"],
  payload: Operation["payload"],
) {
  const id = await enqueue(
    await storage(profile),
    type,
    payload,
    Crypto.randomUUID(),
  );
  await refreshCounts(profile);
  requestSync();
  return id;
}

export function requestSync() {
  requested = true;
  clearTimeout(timer);
  if (!running) void run();
}

async function run() {
  const profile = auth.getState().profile;
  if (!profile) return;
  running = true;
  requested = false;
  try {
    await refreshCounts(profile);
    if (!isCurrent(profile)) return;
    let deviceId = await getSetting("device_id");
    if (!deviceId) {
      deviceId = Crypto.randomUUID();
      await setSetting("device_id", deviceId);
    }
    const db = await storage(profile);
    let sent = false;
    while (isCurrent(profile)) {
      const operations = await batch(db);
      if (!operations.length) break;
      for (const row of operations)
        await db.runAsync(
          "UPDATE outbox SET attempts=attempts+1 WHERE client_id=?",
          row.client_id,
        );
      const options = jsonPost({ device_id: deviceId, operations });
      options.headers = { ...options.headers, "X-Device-ID": deviceId };
      const { results } = await api<{ results: Result[] }>(
        "/api/v1/sync/",
        options,
      );
      await applyResults(db, operations, results);
      sent = true;
      await refreshCounts(profile);
    }
    if (isCurrent(profile) && (sent || !status.getState().saveData))
      await pullFarmers(profile);
    failures = 0;
  } catch {
    if (isCurrent(profile))
      timer = setTimeout(requestSync, backoff(failures++));
  } finally {
    running = false;
    if (requested) requestSync();
  }
}
