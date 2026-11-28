import type { ApiError } from "../types";

const BASE = "/api/v1";

export class HttpError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let accessToken: string | null = localStorage.getItem("sas_access");
let refreshToken: string | null = localStorage.getItem("sas_refresh");
let onUnauthorized: (() => void) | null = null;

export function setTokens(access: string | null, refresh: string | null): void {
  accessToken = access;
  refreshToken = refresh;
  if (access) localStorage.setItem("sas_access", access);
  else localStorage.removeItem("sas_access");
  if (refresh) localStorage.setItem("sas_refresh", refresh);
  else localStorage.removeItem("sas_refresh");
}

export function getAccessToken(): string | null {
  return accessToken;
}

/** Registered by AuthContext so a failed refresh redirects to /login. */
export function setUnauthorizedHandler(fn: () => void): void {
  onUnauthorized = fn;
}

async function tryRefresh(): Promise<boolean> {
  if (!refreshToken) return false;
  try {
    const res = await fetch(`${BASE}/auth/refresh`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { accessToken: string; refreshToken: string };
    setTokens(data.accessToken, data.refreshToken);
    return true;
  } catch {
    return false;
  }
}

async function request<T>(
  method: string,
  path: string,
  options: { body?: unknown; query?: Record<string, string | number | undefined>; raw?: boolean } = {}
): Promise<T> {
  const url = new URL(BASE + path, window.location.origin);
  if (options.query) {
    for (const [k, v] of Object.entries(options.query)) {
      if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
    }
  }

  const doFetch = () =>
    fetch(url.toString(), {
      method,
      headers: {
        ...(options.body !== undefined ? { "content-type": "application/json" } : {}),
        ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });

  let res = await doFetch();

  // One transparent refresh-and-retry on 401.
  if (res.status === 401 && accessToken && (await tryRefresh())) {
    res = await doFetch();
  }

  if (res.status === 401 && !path.startsWith("/auth/login")) {
    setTokens(null, null);
    onUnauthorized?.();
  }

  if (!res.ok) {
    let payload: ApiError | undefined;
    try {
      payload = (await res.json()) as ApiError;
    } catch {
      /* non-JSON error body */
    }
    throw new HttpError(
      res.status,
      payload?.error?.code ?? "http_error",
      payload?.error?.message ?? `Request failed (${res.status})`,
      payload?.error?.details
    );
  }

  if (options.raw) return res as unknown as T;
  return (await res.json()) as T;
}

export const api = {
  get: <T>(path: string, query?: Record<string, string | number | undefined>) =>
    request<T>("GET", path, { query }),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, { body }),
  put: <T>(path: string, body?: unknown) => request<T>("PUT", path, { body }),
  del: <T>(path: string) => request<T>("DELETE", path),
  raw: (path: string, query?: Record<string, string | number | undefined>) =>
    request<Response>("GET", path, { query, raw: true }),
};
