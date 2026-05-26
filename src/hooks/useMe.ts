import { useQuery } from "@tanstack/react-query";
import { useApi } from "./useApi";

interface MeResponse {
  userId: string;
  org: { id: string; name: string; clerkOrgId: string | null };
  // B10 / ADR-002 — caller's role in this org. Frontend uses this to
  // gate Owner-only UI (team admin, settings). Backend re-checks via
  // requireRole — UI gating is convenience, not security.
  membership?: {
    role: "Owner" | "Approver" | "Viewer";
    joinedAt: string;
  };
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
