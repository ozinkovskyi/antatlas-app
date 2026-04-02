import { useQuery } from "@tanstack/react-query";
import { useApi } from "./useApi";

interface SettingsResponse {
  github: { connected: boolean; accountLogin?: string; accountType?: string; createdAt?: string; installationId?: number };
  confluence: { connected: boolean; siteUrl?: string; lastSyncedAt?: string | null };
  slack: { connected: boolean; channelName?: string };
  champions: { id: string; clerkUserId: string; displayName: string; email?: string; serviceName: string }[];
}

export function useSettings() {
  const api = useApi();
  return useQuery({
    queryKey: ["settings"],
    queryFn: () => api.get<SettingsResponse>("/api/v1/settings"),
  });
}
