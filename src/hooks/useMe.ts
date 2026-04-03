import { useQuery } from "@tanstack/react-query";
import { useApi } from "./useApi";

interface MeResponse {
  userId: string;
  org: { id: string; name: string; clerkOrgId: string | null };
  connections: {
    github: { connected: boolean; accountLogin?: string };
    confluence: { connected: boolean; siteUrl?: string };
  };
}

export function useMe() {
  const api = useApi();
  return useQuery({
    queryKey: ["me"],
    queryFn: () => api.get<MeResponse>("/api/v1/me"),
  });
}
