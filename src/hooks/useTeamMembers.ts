import { useQuery } from "@tanstack/react-query";
import { useApi } from "./useApi";
import { isMock } from "@/lib/demoMode";

// A8 — minimal members surface. Tier A surfaces raw clerkUserIds; a
// Tier B / follow-up enrichment will join Clerk display names. Until
// then the pilot customer can correlate rows with their Clerk dashboard.
export interface TeamMember {
  id: string;
  clerkUserId: string;
  role: string;
  joinedAt: string;
  deactivatedAt: string | null;
  // B1 — Clerk-resolved display name + email; falls back to clerkUserId
  // when the user was deleted from Clerk or the resolver errored.
  displayName: string;
  email: string | null;
}

interface ListResponse {
  members: TeamMember[];
}

export function useTeamMembers() {
  const api = useApi();
  return useQuery({
    queryKey: ["team-members", isMock()],
    queryFn: async () => {
      if (isMock()) {
        return [
          {
            id: "mock-1",
            clerkUserId: "user_mock_owner",
            displayName: "Mock Owner",
            email: "owner@mock.test",
            role: "owner",
            joinedAt: new Date("2026-01-01").toISOString(),
            deactivatedAt: null,
          },
        ] satisfies TeamMember[];
      }
      const res = await api.get<ListResponse>("/api/v1/team/members");
      return res.members;
    },
  });
}
