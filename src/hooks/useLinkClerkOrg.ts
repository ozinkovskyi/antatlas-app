import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useApi } from "./useApi";

// L2 — mutation that links the current AntAtlas Org to a Clerk Org. Backend
// validates the requesting user is admin in the target Clerk Org and refuses
// to silently overwrite an existing link (see orgs.ts PUT handler).
//
// On success, invalidates `["me"]` so the Settings page's "linked" state
// flips without a manual refresh.

interface LinkResponse {
  org: {
    id: string;
    name: string;
    clerkOrgId: string | null;
  };
}

interface LinkInput {
  clerkOrgId: string;
}

export function useLinkClerkOrg() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation<LinkResponse, Error, LinkInput>({
    mutationFn: (input) => api.put<LinkResponse>("/api/v1/orgs/link-clerk", input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["me"] });
      qc.invalidateQueries({ queryKey: ["settings"] });
    },
  });
}
