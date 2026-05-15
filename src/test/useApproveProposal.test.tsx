import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { DocUpdateProposal } from "@/data/types";

// E1 + E3 — focused unit test for `useApproveProposal` optimistic update.
// We stub `useApi` so the mutation can resolve or reject under our control,
// then assert the proposals cache flips to "applying" before resolve and
// rolls back on error.

const mockApiPost = vi.fn();
vi.mock("@/hooks/useApi", () => ({
  useApi: () => ({ post: mockApiPost, get: vi.fn(), put: vi.fn(), delete: vi.fn() }),
}));

// `isMock()` must return false so the hook hits the real branch (the mock
// branch would short-circuit api.post entirely).
vi.mock("@/lib/demoMode", () => ({
  isMock: () => false,
  getDemoSession: () => null,
}));

import { useApproveProposal } from "@/hooks/useProposals";

function buildProposal(overrides: Partial<DocUpdateProposal> = {}): DocUpdateProposal {
  return {
    id: "prop-1",
    orgId: "org-1",
    matchId: "match-1",
    docSourceId: "ds-1",
    triggeringState: "stale",
    status: "open",
    changeSummary: null,
    relatedCommits: null,
    dismissedReason: null,
    dismissedCategory: null,
    draftBodyHash: "sha256-x",
    draftedAt: "2026-04-20T00:05:00Z",
    draftSignalIds: [],
    draftEventIds: [],
    draftModel: null,
    draftError: null,
    applyingAt: null,
    appliedAt: null,
    confluenceDraftLink: null,
    applyError: null,
    applyErrorDetail: null,
    createdAt: "2026-04-20T00:00:00Z",
    updatedAt: "2026-04-20T00:05:00Z",
    ...overrides,
  };
}

function wrap(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("useApproveProposal — optimistic update + rollback (E1)", () => {
  it("optimistically flips list cache to status='applying' before the network resolves", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const proposal = buildProposal();
    const listKey = ["proposals", { matchId: "match-1", status: "open" }, false];
    client.setQueryData<DocUpdateProposal[]>(listKey, [proposal]);

    // Hold the network promise so we can inspect cache mid-flight.
    let resolveNetwork: (v: unknown) => void = () => {};
    mockApiPost.mockReturnValue(
      new Promise((r) => {
        resolveNetwork = r;
      }),
    );

    const { result } = renderHook(() => useApproveProposal(), { wrapper: wrap(client) });

    act(() => {
      result.current.mutate({ id: "prop-1" });
    });

    // Optimistic flip happens synchronously inside onMutate — wait one tick.
    await waitFor(() => {
      const rows = client.getQueryData<DocUpdateProposal[]>(listKey);
      expect(rows?.[0]?.status).toBe("applying");
      expect(rows?.[0]?.applyingAt).not.toBeNull();
    });

    // Resolve to let the mutation settle (otherwise vitest hangs).
    resolveNetwork({ applying: true, writebackEnabled: false });
    await waitFor(() => expect(result.current.isPending).toBe(false));
  });

  it("rolls back the list cache when the network call rejects", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const proposal = buildProposal();
    const listKey = ["proposals", { matchId: "match-1", status: "open" }, false];
    client.setQueryData<DocUpdateProposal[]>(listKey, [proposal]);

    mockApiPost.mockRejectedValue(new Error("network failed"));

    const { result } = renderHook(() => useApproveProposal(), { wrapper: wrap(client) });

    await act(async () => {
      result.current.mutate({ id: "prop-1" });
      await new Promise((r) => setTimeout(r, 0));
    });

    // The onSettled handler invalidates the query — but with no fetcher
    // wired up in the test harness, the cache stays at whatever onError set
    // it to. The CRITICAL assertion is "status is NOT 'applying'": the
    // optimistic flip got undone. Anything except `applying` is a pass.
    await waitFor(() => expect(result.current.isError).toBe(true));
    const rows = client.getQueryData<DocUpdateProposal[]>(listKey);
    expect(rows?.[0]?.status).not.toBe("applying");
  });

  it("posts to /api/v1/proposals/:id/approve with an empty body", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    mockApiPost.mockResolvedValue({ applying: true, writebackEnabled: false });

    const { result } = renderHook(() => useApproveProposal(), { wrapper: wrap(client) });

    await act(async () => {
      result.current.mutate({ id: "prop-1" });
      await new Promise((r) => setTimeout(r, 0));
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mockApiPost).toHaveBeenCalledWith("/api/v1/proposals/prop-1/approve", {});
  });
});
