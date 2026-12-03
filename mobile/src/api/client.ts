import { apiUrl } from "../lib/env";
import { logBytes } from "../lib/bandwidth";
import { auth, setTokens, type Tokens } from "../store/auth";

export class ApiError extends Error {
  constructor(
    public status: number,
    public data: unknown,
  ) {
    super(`API request failed (${status})`);
  }
}

const conditional = new Map<string, { etag: string; data: unknown }>();
auth.subscribe((next, previous) => {
  if (!next.tokens || next.profile?.id !== previous.profile?.id)
    conditional.clear();
});
let refreshing: Promise<string | null> | undefined;

async function refresh() {
  const current = auth.getState().tokens;
  if (!current) return null;
  const response = await fetch(
    `${apiUrl}/api/auth/token/refresh/`,
    jsonPost({ refresh: current.refresh }),
  );
  if (auth.getState().tokens !== current)
    return auth.getState().tokens?.access ?? null;
  if (!response.ok) {
    if (response.status === 400 || response.status === 401)
      await setTokens(null);
    else throw new ApiError(response.status, null);
    return null;
  }
  const tokens: Tokens = await response.json();
  if (auth.getState().tokens !== current)
    return auth.getState().tokens?.access ?? null;
  await setTokens(tokens);
  return tokens.access;
}

export function jsonPost(body: unknown): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

export async function endSession() {
  const refresh = auth.getState().tokens?.refresh;
  try {
    if (refresh) await api("/api/auth/logout/", jsonPost({ refresh }), false);
  } finally {
    await setTokens(null);
  }
}

export async function api<T>(
  path: string,
  options: RequestInit = {},
  authenticated = true,
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  headers.set("Accept-Encoding", "gzip");
  const key = path;
  const saved =
    authenticated && (!options.method || options.method === "GET")
      ? conditional.get(key)
      : undefined;
  if (saved) headers.set("If-None-Match", saved.etag);

  const access = auth.getState().tokens?.access;
  if (authenticated && access) headers.set("Authorization", `Bearer ${access}`);
  let response = await fetch(apiUrl + path, { ...options, headers });
  if (response.status === 401 && authenticated && access) {
    const latest = auth.getState().tokens?.access;
    if (latest) {
      const renewed =
        latest !== access
          ? latest
          : await (refreshing ??= refresh().finally(() => {
              refreshing = undefined;
            }));
      if (renewed) {
        headers.set("Authorization", `Bearer ${renewed}`);
        response = await fetch(apiUrl + path, { ...options, headers });
        if (
          response.status === 401 &&
          auth.getState().tokens?.access === renewed
        )
          await setTokens(null);
      }
    }
  }
  if (response.status === 304 && saved) {
    logBytes(path, 304, 0);
    return saved.data as T;
  }
  const body = await response.text();
  const transferred = response.headers.get("Content-Length");
  logBytes(
    path,
    response.status,
    transferred ? Number(transferred) : new TextEncoder().encode(body).length,
  );
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    data = null;
  }
  if (!response.ok) throw new ApiError(response.status, data);
  const etag = response.headers.get("ETag");
  if (
    etag &&
    authenticated &&
    auth.getState().tokens &&
    (!options.method || options.method === "GET")
  ) {
    if (conditional.size >= 80)
      conditional.delete(conditional.keys().next().value!);
    conditional.set(key, { etag, data });
  }
  return data as T;
}
