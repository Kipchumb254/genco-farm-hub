/** Browser client for the Dashboard. No third-party backend SDK is used. */

export type DashboardRecord<T> = T & { id: string };
export type CollectionFetchOptions = {
  ttlMs?: number;
  noDateFilter?: boolean;
  startDate?: string;
  endDate?: string;
  page?: number;
  limit?: number;
  fields?: readonly string[];
};
export type BatchCollectionRequest = {
  key?: string;
  path: string;
  programme?: string;
  programmes?: readonly string[];
  options?: CollectionFetchOptions;
};

const tokenKey = "genco:access-token";
const refreshKey = "genco:refresh-token";
const apiBase = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");
const url = (path: string) => `${apiBase}${path.startsWith("/") ? path : `/${path}`}`;
const tokenStore = window.sessionStorage;

export type SessionUser = { id: string; email: string; displayName?: string };
export type Tokens = { access: string; refresh?: string };
let currentUser: SessionUser | null = null;
export const session = { get currentUser() { return currentUser; } };
export const getAccessToken = () => tokenStore.getItem(tokenKey);
export const hasSession = () => Boolean(getAccessToken() || tokenStore.getItem(refreshKey));

export const setSession = (tokens: Tokens, user: SessionUser | null) => {
  tokenStore.setItem(tokenKey, tokens.access);
  if (tokens.refresh) tokenStore.setItem(refreshKey, tokens.refresh);
  currentUser = user;
};
export const clearSession = () => {
  tokenStore.removeItem(tokenKey);
  tokenStore.removeItem(refreshKey);
  currentUser = null;
};

export async function endSession() {
  const refresh = tokenStore.getItem(refreshKey);
  try {
    if (refresh) {
      await fetch(url("/api/auth/logout/"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh }),
      });
    }
  } finally {
    clearSession();
  }
}

let refreshInFlight: Promise<string | null> | null = null;
async function refreshAccessToken() {
  const refresh = tokenStore.getItem(refreshKey);
  if (!refresh) return null;
  const response = await fetch(url("/api/auth/token/refresh/"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refresh }),
  });
  if (!response.ok) {
    clearSession();
    return null;
  }
  const tokens = await response.json() as Tokens;
  setSession(tokens, currentUser);
  return tokens.access;
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const send = async (token: string | null) => {
    const headers = new Headers(init.headers);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (init.body && !headers.has("Content-Type") && !(init.body instanceof FormData)) {
      headers.set("Content-Type", "application/json");
    }
    return fetch(url(path), { ...init, headers });
  };
  const token = getAccessToken();
  let response = await send(token);
  if (response.status === 401 && hasSession() && path !== "/api/auth/token/refresh/") {
    const renewed = await (refreshInFlight ??= refreshAccessToken().finally(() => { refreshInFlight = null; }));
    if (renewed) response = await send(renewed);
  }
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.detail || body.message || "The server could not complete the request.");
  return body as T;
}

export async function signInWithPassword(email: string, password: string) {
  return request<{ access: string; refresh: string }>("/api/auth/token/", {
    method: "POST", body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
  });
}
export async function createDashboardUser(email: string, password: string) {
  return request<SessionUser>("/api/v1/dashboard/users/", {
    method: "POST", body: JSON.stringify({ email, password }),
  });
}
export async function removeDashboardUser(id: string) {
  if (!id) throw new Error("The account identifier is missing.");
  return request(`/api/v1/dashboard/users/${id}/`, { method: "DELETE" });
}
export async function getMyProfile() {
  return request<{ id: number; name: string; role: string; email: string; programmes: Array<{ id: number; name: string }> }>("/api/auth/me/");
}

const collectionPath = (path: string) => path.split("/").filter(Boolean);
const collectionUrl = (path: string) => `/api/v1/dashboard/${encodeURIComponent(path)}/`;
const recordUrl = (collection: string, id: string) => `${collectionUrl(collection)}${encodeURIComponent(id)}/`;

/** Explicit CRUD helpers used by dashboard pages. */
const recordAddress = (path: string) => {
  const [collection, id, ...nested] = collectionPath(path);
  if (!collection) throw new Error("A collection is required.");
  if (nested.length) throw new Error("Use applyRecordUpdates for field-level updates.");
  return { collection, id };
};
export async function createRecord<T extends Record<string, unknown> = Record<string, unknown>>(collection: string, data: T = {} as T) {
  const target = recordAddress(collection);
  return request<DashboardRecord<T>>(collectionUrl(target.collection), { method: "POST", body: JSON.stringify(data) });
}
export async function replaceRecord<T extends Record<string, unknown>>(path: string, data: T) {
  const target = recordAddress(path);
  if (!target.id) return createRecord(target.collection, data);
  if (target.collection === "users") return request(`/api/v1/dashboard/users/${target.id}/`, { method: "PATCH", body: JSON.stringify(data) });
  return request<DashboardRecord<T>>(recordUrl(target.collection, target.id), { method: "PUT", body: JSON.stringify(data) });
}
export async function updateRecord<T extends Record<string, unknown>>(path: string, data: T) {
  const target = recordAddress(path);
  if (!target.id) return createRecord(target.collection, data);
  if (target.collection === "users") return request(`/api/v1/dashboard/users/${target.id}/`, { method: "PATCH", body: JSON.stringify(data) });
  return request<DashboardRecord<T>>(recordUrl(target.collection, target.id), { method: "PATCH", body: JSON.stringify(data) });
}
export async function deleteRecord(path: string) {
  const target = recordAddress(path);
  if (!target.id) throw new Error("A record identifier is required.");
  if (target.collection === "users") return request(`/api/v1/dashboard/users/${target.id}/`, { method: "DELETE" });
  return request(recordUrl(target.collection, target.id), { method: "DELETE" });
}
export async function applyRecordUpdates(updates: Record<string, unknown>) {
  await Promise.all(Object.entries(updates).map(async ([path, value]) => {
    const [collection, id, ...fields] = collectionPath(path);
    if (!collection || !id) throw new Error("Bulk updates must include a collection and record identifier.");
    if (fields.length === 0) {
      if (value === null) return deleteRecord(`${collection}/${id}`);
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("A record update must be an object.");
      return updateRecord(`${collection}/${id}`, value as Record<string, unknown>);
    }
    const patch = fields.reduceRight<Record<string, unknown>>((result, field) => ({ [field]: result }), value as Record<string, unknown>);
    return updateRecord(`${collection}/${id}`, patch);
  }));
}
export function pollCollection<T = Record<string, unknown>>(collection: string, next: (records: DashboardRecord<T>[]) => void, fail?: (error: Error) => void) {
  const load = () => fetchCollection<T>(collection).then(next).catch((error) => fail?.(error instanceof Error ? error : new Error(String(error))));
  load();
  const interval = window.setInterval(load, 30_000);
  return () => window.clearInterval(interval);
}
export const nowIso = () => new Date().toISOString();
export const clearCollectionCache = (_collection?: string) => undefined;
export async function createFilePreviewUrl(_path: string, file: File): Promise<string> {
  return URL.createObjectURL(file);
}

export async function fetchCollection<T = Record<string, unknown>>(
  path: string, options: number | CollectionFetchOptions = {},
): Promise<DashboardRecord<T>[]> {
  const opts = typeof options === "number" ? { ttlMs: options } : options;
  const params = new URLSearchParams();
  if (opts.limit) params.set("limit", String(opts.limit));
  const suffix = params.size ? `?${params}` : "";
  if (path === "users") return request<DashboardRecord<T>[]>("/api/v1/dashboard/users/");
  return request<DashboardRecord<T>[]>(`${collectionUrl(path)}${suffix}`);
}

const programmeOf = (record: Record<string, unknown>) => String(record.programme ?? record.Programme ?? "").trim().toUpperCase();
export async function fetchCollectionByProgramme<T = Record<string, unknown>>(
  path: string, programme: string, options?: number | CollectionFetchOptions,
) {
  return (await fetchCollection<T>(path, options)).filter((record) => programmeOf(record) === programme.trim().toUpperCase());
}
export async function fetchCollectionByProgrammes<T = Record<string, unknown>>(
  path: string, programmes: readonly string[], options?: number | CollectionFetchOptions,
) {
  const allowed = new Set(programmes.map((item) => item.trim().toUpperCase()));
  return (await fetchCollection<T>(path, options)).filter((record) => allowed.has(programmeOf(record)));
}
export async function fetchCollectionsBatch<T = Record<string, unknown>>(requests: readonly BatchCollectionRequest[]) {
  return Object.fromEntries(await Promise.all(requests.map(async (item) => {
    const records = item.programmes ? await fetchCollectionByProgrammes<T>(item.path, item.programmes, item.options)
      : item.programme ? await fetchCollectionByProgramme<T>(item.path, item.programme, item.options)
      : await fetchCollection<T>(item.path, item.options);
    return [item.key ?? item.path, records];
  }))) as Record<string, DashboardRecord<T>[]>;
}

export function pollCollectionByProgramme<T = Record<string, unknown>>(path: string, programme: string, next: (records: Record<string, T>) => void, fail?: (error: Error) => void, options?: CollectionFetchOptions) {
  const load = () => fetchCollectionByProgramme<T>(path, programme, options).then((rows) => next(Object.fromEntries(rows.map((row) => [row.id, row])))).catch((error) => fail?.(error));
  load(); const interval = window.setInterval(load, 30_000); return () => window.clearInterval(interval);
}
export function pollCollectionByProgrammes<T = Record<string, unknown>>(path: string, programmes: readonly string[], next: (records: Record<string, T>) => void, fail?: (error: Error) => void, options?: CollectionFetchOptions) {
  const load = () => fetchCollectionByProgrammes<T>(path, programmes, options).then((rows) => next(Object.fromEntries(rows.map((row) => [row.id, row])))).catch((error) => fail?.(error));
  load(); const interval = window.setInterval(load, 30_000); return () => window.clearInterval(interval);
}
