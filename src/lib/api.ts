import {
  isMock,
  getDemoSession,
  setDemoGithubConnected,
  setDemoConfluenceConnected,
} from "./demoMode";

export const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3001";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

// Serve mock responses for backend paths that bypass the React-Query hooks
// (onboarding's install-url, IntegrationGate's status pings, /api/v1/me). The
// hooks that already have their own mock branches (useFreshness, useRepos,
// useSettings, …) never reach this layer in mock mode, so the routes below
// only cover what's left.
//
// Returns a Promise<T> when the path is intercepted, or `undefined` to let the
// real fetch proceed.
function tryMockApi<T>(path: string, method: string, body: unknown): Promise<T> | undefined {
  if (!isMock()) return undefined;
  const session = getDemoSession();
  const githubConnected = session ? session.githubConnected : true;
  const confluenceConnected = session ? session.confluenceConnected : true;

  if (method === "GET" && path === "/api/v1/github/status") {
    return Promise.resolve({ connected: githubConnected } as T);
  }
  if (method === "GET" && path === "/api/v1/confluence/status") {
    return Promise.resolve({ connected: confluenceConnected } as T);
  }
  if (method === "GET" && path === "/api/v1/me") {
    return Promise.resolve({
      userId: "user-mock-001",
      org: { id: "org-mock-001", name: "Acme", clerkOrgId: null },
      connections: {
        github: { connected: githubConnected, accountLogin: "acme" },
        confluence: { connected: confluenceConnected, siteUrl: "https://acme.atlassian.net" },
      },
    } as T);
  }
  if (method === "GET" && path === "/api/v1/github/install-url") {
    // The onboarding page redirects window.location to whatever URL we
    // return here. By echoing back the same path with `installation_id=demo`
    // we kick the existing callback effect (lines 40-54) without ever
    // leaving the SPA — and the effect's POST to /github/callback hits the
    // mock branch below, marking the demo session connected.
    return Promise.resolve({
      url: `${window.location.pathname}?installation_id=demo`,
    } as T);
  }
  if (method === "POST" && path === "/api/v1/github/callback") {
    setDemoGithubConnected();
    return Promise.resolve({ ok: true } as T);
  }
  if (method === "GET" && path === "/api/v1/confluence/auth-url") {
    // Same trick — same-page redirect with the param the onboarding effect
    // listens for. Marks confluence connected on land.
    setDemoConfluenceConnected();
    return Promise.resolve({
      url: `${window.location.pathname}?confluence_connected=true`,
    } as T);
  }
  if (method === "POST" && path === "/api/v1/orgs") {
    return Promise.resolve({ id: "org-mock-001", name: "Acme" } as T);
  }
  if (method === "POST" && path === "/api/v1/freshness/refresh") {
    return Promise.resolve({ status: "ok" } as T);
  }
  return undefined;
}

export function makeApiClient(getToken: () => Promise<string | null>) {
  async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const method = (options.method ?? "GET").toUpperCase();
    let parsedBody: unknown = undefined;
    if (typeof options.body === "string") {
      try { parsedBody = JSON.parse(options.body); } catch { /* ignore */ }
    }
    const mocked = tryMockApi<T>(path, method, parsedBody);
    if (mocked) return mocked;

    const token = await getToken();
    const headers: Record<string, string> = {
      ...(options.body != null ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
    if (options.headers) {
      Object.assign(headers, options.headers);
    }
    const res = await fetch(`${API_URL}${path}`, { ...options, headers });
    if (!res.ok) {
      const body = await res.json().catch(() => ({})) as { error?: string; message?: string };
      throw new ApiError(res.status, body.error ?? "UNKNOWN", body.message ?? res.statusText);
    }
    if (res.status === 204 || res.headers.get("content-length") === "0") {
      return undefined as T;
    }
    return res.json() as Promise<T>;
  }

  return {
    get: <T>(path: string) => request<T>(path),
    post: <T>(path: string, body: unknown) =>
      request<T>(path, { method: "POST", body: JSON.stringify(body) }),
    put: <T>(path: string, body: unknown) =>
      request<T>(path, { method: "PUT", body: JSON.stringify(body) }),
    // B11 — PATCH for partial-update endpoints (e.g. team member role).
    patch: <T>(path: string, body: unknown) =>
      request<T>(path, { method: "PATCH", body: JSON.stringify(body) }),
    del: <T>(path: string) => request<T>(path, { method: "DELETE" }),
  };
}

export type ApiClient = ReturnType<typeof makeApiClient>;
