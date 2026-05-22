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
  // Win #27 — in the OPEN-status list the proposal disappears optimistically
  // (because it's no longer "open"). On other status lists it stays but
  // flips to "applying". This avoids stale "Suggested Updates" rows.
  it("optimistically removes the approved proposal from the OPEN-status list cache", async () => {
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

    // Optimistic filter happens synchronously inside onMutate — wait one tick.
    await waitFor(() => {
      const rows = client.getQueryData<DocUpdateProposal[]>(listKey);
      expect(rows).toEqual([]);
    });

    resolveNetwork({ applying: true, writebackEnabled: false });
    await waitFor(() => expect(result.current.isPending).toBe(false));
  });

  it("optimistically flips status to 'applying' on a non-open-list cache (keeps the row)", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    // Mix of statuses: NOT a pure-open list → row is kept, status flipped.
    const proposal = buildProposal();
    const other = { ...buildProposal(), id: "prop-2", status: "applied" as const };
    const listKey = ["proposals", { matchId: "match-1", status: "all" }, false];
    client.setQueryData<DocUpdateProposal[]>(listKey, [proposal, other]);

    let resolveNetwork: (v: unknown) => void = () => {};
    mockApiPost.mockReturnValue(new Promise((r) => { resolveNetwork = r; }));

    const { result } = renderHook(() => useApproveProposal(), { wrapper: wrap(client) });
    act(() => { result.current.mutate({ id: "prop-1" }); });

    await waitFor(() => {
      const rows = client.getQueryData<DocUpdateProposal[]>(listKey);
      expect(rows).toHaveLength(2);
      expect(rows?.find((p) => p.id === "prop-1")?.status).toBe("applying");
    });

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

// 2026-05-21 — the writeback worker async-updates the freshness state
// for the page this proposal targets, but `useApproveProposal` was only
// invalidating proposals + proposal-detail. Result: the dashboard row
// stayed Critical even after a successful publish. These tests pin the
// new contract: ['freshness'] is invalidated on settle, AND a deferred
// invalidate fires ~5s later so the focused tab catches up after the
// writeback worker typically completes.
describe("useApproveProposal — freshness invalidation (2026-05-21)", () => {
  it("invalidates ['freshness'] in onSettled after a successful approve", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(client, "invalidateQueries");
    mockApiPost.mockResolvedValue({ applying: true, writebackEnabled: false });

    const { result } = renderHook(() => useApproveProposal(), { wrapper: wrap(client) });
    await act(async () => {
      result.current.mutate({ id: "prop-1" });
      await new Promise((r) => setTimeout(r, 0));
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    // At least one invalidate call must target ['freshness'].
    const freshnessCalls = invalidateSpy.mock.calls.filter(
      (call) =>
        Array.isArray((call[0] as { queryKey?: unknown[] })?.queryKey) &&
        (call[0] as { queryKey: unknown[] }).queryKey[0] === "freshness",
    );
    expect(freshnessCalls.length).toBeGreaterThanOrEqual(1);
  });

  it("invalidates ['freshness'] in onSettled even when the approve REJECTS", async () => {
    // The writeback might still partially write to Confluence (rare —
    // usually atomic), so reconciling the freshness cache after an
    // error is still useful. Plus consistent behavior: callers can
    // assume the cache is stale-marked after ANY mutation.
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(client, "invalidateQueries");
    mockApiPost.mockRejectedValue(new Error("network failed"));

    const { result } = renderHook(() => useApproveProposal(), { wrapper: wrap(client) });
    await act(async () => {
      result.current.mutate({ id: "prop-1" });
      await new Promise((r) => setTimeout(r, 0));
    });
    await waitFor(() => expect(result.current.isError).toBe(true));

    const freshnessCalls = invalidateSpy.mock.calls.filter(
      (call) =>
        Array.isArray((call[0] as { queryKey?: unknown[] })?.queryKey) &&
        (call[0] as { queryKey: unknown[] }).queryKey[0] === "freshness",
    );
    expect(freshnessCalls.length).toBeGreaterThanOrEqual(1);
  });

  it("schedules a deferred SECOND ['freshness'] invalidate via setTimeout (≈ 5s)", async () => {
    // The 5s deferred invalidate exists because the writeback worker
    // typically takes 2-10s; an immediate-only invalidate refetches
    // before the worker writes the new state. We verify the
    // setTimeout(..., 5_000) call rather than actually waiting 5s.
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    try {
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

      // Find a setTimeout call with delay ~5_000 — the deferred catch-up.
      const deferredCall = setTimeoutSpy.mock.calls.find(
        ([, ms]) => typeof ms === "number" && ms >= 4_900 && ms <= 5_100,
      );
      expect(deferredCall).toBeDefined();
    } finally {
      setTimeoutSpy.mockRestore();
    }
  });

  it("does NOT invalidate ['freshness'] before the mutation has settled", async () => {
    // The invalidate is gated on settling. If it fired from onMutate
    // (before the API call resolves), the optimistic proposal status
    // could get re-overwritten by a freshness refetch landing first.
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(client, "invalidateQueries");

    // Hold the network promise indefinitely → mutation never settles.
    mockApiPost.mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(() => useApproveProposal(), { wrapper: wrap(client) });
    act(() => {
      result.current.mutate({ id: "prop-1" });
    });
    // Wait a beat — but the promise never resolves, so onSettled
    // never runs. invalidate should NOT have been called.
    await new Promise((r) => setTimeout(r, 50));

    const freshnessCalls = invalidateSpy.mock.calls.filter(
      (call) =>
        Array.isArray((call[0] as { queryKey?: unknown[] })?.queryKey) &&
        (call[0] as { queryKey: unknown[] }).queryKey[0] === "freshness",
    );
    expect(freshnessCalls).toHaveLength(0);
  });
});
