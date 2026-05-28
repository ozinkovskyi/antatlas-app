import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApi } from "./useApi";
import { isMock } from "@/lib/demoMode";

export type OrgMemberRole = "Owner" | "Approver" | "Viewer";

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

// Single audit row written by the clerkWebhook member-cap gate when a
// 6th member tries to join an at-cap org. Sized for the dropdown that
// lists "Recent rejected invites" on the Organization members section.
export interface PendingRejection {
  id: string;
  rejectedAt: string;
  clerkUserId: string | null;
}

export interface TeamMembersResponse {
  members: TeamMember[];
  memberCap: number;
  membersActive: number;
  pendingRejections: PendingRejection[];
}

export function useTeamMembers() {
  const api = useApi();
  return useQuery({
    queryKey: ["team-members", isMock()],
    queryFn: async (): Promise<TeamMembersResponse> => {
      if (isMock()) {
        return {
          members: [
            {
              id: "mock-1",
              clerkUserId: "user_mock_owner",
              displayName: "Mock Owner",
              email: "owner@mock.test",
              role: "owner",
              joinedAt: new Date("2026-01-01").toISOString(),
              deactivatedAt: null,
            },
          ],
          memberCap: 10,
          membersActive: 1,
          pendingRejections: [],
        };
      }
      return api.get<TeamMembersResponse>("/api/v1/team/members");
    },
  });
}

// B11 — Owner-only mutations. UI surfaces these as buttons on each row,
// disabled when caller is not Owner (gated separately via useMe.role).
// 403 from backend is the second safety net.

export function useUpdateMemberRole() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, role }: { id: string; role: OrgMemberRole }) =>
      api.patch<{ member: TeamMember }>(`/api/v1/team/members/${id}`, { role }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["team-members"] }),
  });
}

export function useRemoveMember() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.del<unknown>(`/api/v1/team/members/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["team-members"] }),
  });
}
