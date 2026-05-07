// Demo-account flow. When a user signs in with the canned credentials below,
// we bypass Clerk entirely and persist a "demo session" in localStorage. While
// that session exists:
//
//   • ProtectedRoute treats the user as signed-in (no Clerk check).
//   • All hooks that already branch on USE_MOCK pick up the demo session and
//     return JSON fixtures instead of calling the backend.
//   • makeApiClient intercepts the few backend paths the onboarding + topbar
//     flow hits directly (status checks, install-urls, /api/v1/me) and serves
//     mock responses derived from the session state — so the user can walk
//     the onboarding steps end-to-end without a live API.
//
// The session also tracks per-step progress (githubConnected, confluenceConnected,
// syncCompleted) so the onboarding page advances naturally as buttons are clicked.

export const DEMO_EMAIL = "test_antatlas@gmail.com";
export const DEMO_PASSWORD = "Antatlas1!";

const STORAGE_KEY = "antatlas_demo_session_v1";

export interface DemoSession {
  email: string;
  startedAt: string;
  githubConnected: boolean;
  confluenceConnected: boolean;
  syncCompleted: boolean;
}

export function isDemoCredentials(email: string, password: string): boolean {
  return email.trim().toLowerCase() === DEMO_EMAIL && password === DEMO_PASSWORD;
}

export function getDemoSession(): DemoSession | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as DemoSession;
  } catch {
    return null;
  }
}

function writeSession(session: DemoSession): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
}

export function startDemoSession(): DemoSession {
  const session: DemoSession = {
    email: DEMO_EMAIL,
    startedAt: new Date().toISOString(),
    githubConnected: false,
    confluenceConnected: false,
    syncCompleted: false,
  };
  writeSession(session);
  return session;
}

export function endDemoSession(): void {
  window.localStorage.removeItem(STORAGE_KEY);
}

export function isDemoMode(): boolean {
  return getDemoSession() !== null;
}

function patchSession(patch: Partial<DemoSession>): void {
  const current = getDemoSession();
  if (!current) return;
  writeSession({ ...current, ...patch });
}

export function setDemoGithubConnected(): void {
  patchSession({ githubConnected: true });
}

export function setDemoConfluenceConnected(): void {
  patchSession({ confluenceConnected: true });
}

export function setDemoSyncCompleted(): void {
  patchSession({ syncCompleted: true });
}

// Master mock-mode flag. Read by every hook that supports mock data — covers
// both the build-time env-var path (devs running screenshot capture) and the
// runtime demo-account path. Called as a function so each query re-evaluates
// when localStorage changes (the env constant alone wouldn't pick up demo
// session start/end).
const ENV_MOCK = import.meta.env.VITE_USE_MOCK_FRESHNESS === "true";
export function isMock(): boolean {
  return ENV_MOCK || isDemoMode();
}
