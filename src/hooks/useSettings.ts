import { useQuery } from "@tanstack/react-query";
import { useApi } from "./useApi";
import settingsFixtures from "@/data/settingsFixtures.json";
import { isMock, getDemoSession } from "@/lib/demoMode";

interface AttributionRef {
  clerkUserId: string;
  displayName: string;
}

interface ConnectionAttribution {
  // A6 — both ids may be null on pre-A4 rows; UI renders "Unknown".
  originallyConnectedByClerkUserId?: string | null;
  lastRefreshedByClerkUserId?: string | null;
  lastTokenRefreshAt?: string | null;
  // B1 — Clerk-resolved {clerkUserId, displayName} objects. Backend
  // fills these alongside the raw id columns so the UI can render the
  // display name and use the id only as a fallback / tooltip.
  originallyConnectedBy?: AttributionRef | null;
  lastRefreshedBy?: AttributionRef | null;
}

export interface SettingsResponse {
  github: { connected: boolean; accountLogin?: string; accountType?: string; createdAt?: string; installationId?: number } & ConnectionAttribution;
  confluence: { connected: boolean; siteUrl?: string; lastSyncedAt?: string | null } & ConnectionAttribution;
  slack: { connected: boolean; channelName?: string };
  champions: { id: string; clerkUserId: string; displayName: string; email?: string; serviceName: string }[];
}

// Overlay the demo-session per-step progress on top of the canned mock fixture
// so the onboarding flow's button-by-button advance reflects in the visible
// connection state. Env-var mock (no demo session) returns the fixture as-is —
// both integrations pre-connected, onboarding auto-skips.
function buildMockSettings(): SettingsResponse {
  const base = settingsFixtures as SettingsResponse;
  const session = getDemoSession();
  if (!session) return base;
  return {
    ...base,
    github: { ...base.github, connected: session.githubConnected },
    confluence: { ...base.confluence, connected: session.confluenceConnected },
  };
}

export function useSettings() {
  const api = useApi();
  return useQuery({
    queryKey: ["settings", isMock()],
    queryFn: () => {
      if (isMock()) return buildMockSettings();
      return api.get<SettingsResponse>("/api/v1/settings");
    },
  });
}
