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
  recent: { type: Operation["type"]; pending: number; failed: number; hasDuplicate: boolean }[];
  saveData: boolean;
  socket: "offline" | "connecting" | "connected" | "retrying";
}>(() => ({
  online: false,
  pending: 0,
  recent: [],
  saveData: true,
  socket: "offline",
}));

auth.subscribe(({ profile }, previous) => {
  const scope = profile ? profileScope(profile) : null;
  const prior = previous.profile ? profileScope(previous.profile) : null;
  if (scope !== prior) status.setState({ pending: 0, recent: [] });
});

let active = false;
let running = false;
let currentRun: Promise<void> | undefined;
let requested = false;
let failures = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

function isCurrent(profile: Profile) {
  const current = auth.getState().profile;
  return !!current && profileScope(current) === profileScope(profile) && active;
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
    status.setState({ online: true });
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
  const rows = await db.getAllAsync<{
    status: string;
    type: Operation["type"];
    total: number;
    has_duplicate: number;
  }>(
    `SELECT status,type,COUNT(*) AS total,
      MAX(CASE WHEN errors LIKE '%A farmer with these details has already been enrolled.%' THEN 1 ELSE 0 END) AS has_duplicate
      FROM outbox GROUP BY status,type`,
  );
  const recent = await db.getAllAsync<{ type: Operation["type"] }>(
    `SELECT type FROM (
      SELECT type,last_used FROM sync_activity
      UNION ALL SELECT type,created_at FROM outbox
    ) GROUP BY type ORDER BY MAX(last_used) DESC LIMIT 3`,
  );
  if (
    auth.getState().profile &&
    profileScope(auth.getState().profile!) === profileScope(profile)
  ) {
    const pending = rows.filter((row) => row.status === "pending");
    status.setState({
      pending: pending.reduce((total, row) => total + row.total, 0),
      recent: recent.map(({ type }) => ({
        type,
        pending: pending.find((row) => row.type === type)?.total ?? 0,
        hasDuplicate: rows.some((row) => row.type === type && row.status === "failed" && row.has_duplicate === 1),
        failed:
          rows.find((row) => row.type === type && row.status === "failed")
            ?.total ?? 0,
      })),
    });
  }
}

export function setAvailability(foreground: boolean) {
  active = foreground;
  if (active) requestSync();
  else clearTimeout(timer);
}

export async function saveOperation(
  profile: Profile,
  type: Operation["type"],
  payload: Operation["payload"],
) {
  const db = await storage(profile);
  const id = await enqueue(db, type, payload, Crypto.randomUUID());
  if (!isCurrent(profile)) {
    await refreshCounts(profile);
    return false;
  }
  requestSync();
  if (
    type !== "farmer.upsert" &&
    type !== "offtake.create" &&
    type !== "farmer.update" &&
    type !== "fodder.enroll" &&
    type !== "fodder.update" &&
    type !== "training.create" &&
    type !== "per_diem.create" &&
    type !== "fuel.create"
  )
    return false;

  // A concurrent run may already have queried its batch when this entry was saved.
  let delivery = currentRun;
  while (delivery) {
    await delivery;
    const row = await db.getFirstAsync<{
      status: string;
      errors: string | null;
    }>("SELECT status,errors FROM outbox WHERE client_id=?", id);
    if (!row) return true;
    if (row.status === "failed") {
      const errors = row.errors ? (JSON.parse(row.errors) as string[]) : [];
      throw new Error(errors.join(" ") || "The server rejected this entry.");
    }
    if (delivery === currentRun) break;
    delivery = currentRun;
  }
  return false;
}

export function requestSync() {
  requested = true;
  clearTimeout(timer);
  if (!running) currentRun = run();
  return currentRun;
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
      const controller = new AbortController();
      const deadline = setTimeout(() => controller.abort(), 15_000);
      const { results } = await api<{ results: Result[] }>("/api/v1/sync/", {
        ...options,
        signal: controller.signal,
      })
        .catch((error) => {
          status.setState({ online: false });
          throw error;
        })
        .finally(() => clearTimeout(deadline));
      status.setState({ online: true });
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
