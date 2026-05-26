import { useQuery } from "@tanstack/react-query";
import { useApi } from "./useApi";
import { isMock } from "@/lib/demoMode";

// B2 — recent activity feed for Settings → Recent Activity panel.
export interface AuditEvent {
  id: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  actor: { clerkUserId: string; displayName: string } | null;
}

interface ListResponse {
  items: AuditEvent[];
  total: number;
  page: number;
  pageSize: number;
}

interface Params {
  actionPrefix?: string;
  pageSize?: number;
}

export function useAuditEvents(params: Params = {}) {
  const api = useApi();
  const { actionPrefix, pageSize = 20 } = params;
  return useQuery({
    queryKey: ["audit-events", { actionPrefix, pageSize }, isMock()],
    queryFn: async () => {
      if (isMock()) {
        return {
          items: [
            {
              id: "ev-mock-1",
              action: "settings.slack.updated",
              entityType: null,
              entityId: null,
              metadata: { channel: "#docs" },
              createdAt: new Date().toISOString(),
              actor: { clerkUserId: "user_mock_owner", displayName: "Mock Owner" },
            },
          ],
          total: 1,
          page: 1,
          pageSize,
        } satisfies ListResponse;
      }
      const qs = new URLSearchParams({ pageSize: String(pageSize) });
      if (actionPrefix) qs.set("actionPrefix", actionPrefix);
      return api.get<ListResponse>(`/api/v1/audit/events?${qs.toString()}`);
    },
  });
}
