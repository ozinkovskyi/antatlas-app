import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { FreshnessItem } from "@/data/types";

// 2026-05-21 — `useMarkPageUpdated` gained the optimistic-mutation
// pattern after a UX bug: the user clicked "Mark as updated", the API
// returned 202 immediately, the hook invalidated ['freshness'], the
// refetch hit the API BEFORE the worker drained COMPUTE_FRESHNESS, and
// the dashboard rendered stale data forever (until manual reload).
//
// These tests pin the contract:
//   • onMutate snapshots every cached ['freshness', 'pages'] list
//   • Optimistic write flips the targeted row to status='green',
//     staleDays=0, commits=[], triggerSummary=null, topEvidence cleared
//   • Other rows stay untouched
//   • Multiple cached lists (e.g. score-filtered) all get the write
//   • Draft pages stay 'draft' (not auto-promoted to green)
//   • onError restores the snapshot
//   • onSettled invalidates ['freshness']

const mockApiPost = vi.fn();
vi.mock("@/hooks/useApi", () => ({
  useApi: () => ({ post: mockApiPost, get: vi.fn(), put: vi.fn(), delete: vi.fn() }),
}));

vi.mock("@/lib/demoMode", () => ({
  isMock: () => false,
  getDemoSession: () => null,
}));

import { useMarkPageUpdated } from "@/hooks/useFreshness";

function buildRow(overrides: Partial<FreshnessItem> = {}): FreshnessItem {
  return {
    id: "fs-1",
    pageId: "page-1",
    status: "red",
    pageTitle: "API Reference",
    space: "API",
    repo: "acme/api",
    staleDays: 44,
    lastCodeChange: "2026-05-20T00:00:00Z",
    lastDocUpdate: "2026-04-07T00:00:00Z",
    confluenceUrl: "https://acme.atlassian.net/wiki/spaces/X/pages/p",
    commits: [
      {
        sha: "abc1234",
        message: "fix: something",
        author: "alice",
        date: "2026-05-20T00:00:00Z",
        filesChanged: ["src/index.ts"],
        url: "",
        commitKind: "fix",
      },
    ],
    isAiGenerated: false,
    matchId: "match-1",
    matchStatus: "confirmed",
    transitionedAt: null,
    matchConfidence: 92,
    triggerSummary: "Doc is 44 days behind",
    topEvidence: {
      events: [
        {
          id: "e1",
          commitSha: "abc1234",
          commitHeadline: "fix: something",
          commitKind: "fix",
          authorLogin: "alice",
          authorName: "Alice",
          authoredAt: "2026-05-20T00:00:00Z",
          repoName: "api",
          repoFullName: "acme/api",
          filesChanged: ["src/index.ts"],
        },
      ],
      signals: [],
    },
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

describe("useMarkPageUpdated — optimistic update", () => {
  it("flips the targeted row to status='green', staleDays=0, commits=[] immediately", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const listKey = ["freshness", "pages", undefined, false];
    client.setQueryData<FreshnessItem[]>(listKey, [buildRow()]);

    let resolveNetwork: (v: unknown) => void = () => {};
    mockApiPost.mockReturnValue(
      new Promise((r) => {
        resolveNetwork = r;
      }),
    );

    const { result } = renderHook(() => useMarkPageUpdated(), { wrapper: wrap(client) });
    act(() => {
      result.current.mutate("page-1");
    });

    // Optimistic flip should appear before the network resolves.
    await waitFor(() => {
      const rows = client.getQueryData<FreshnessItem[]>(listKey);
      expect(rows?.[0]?.status).toBe("green");
      expect(rows?.[0]?.staleDays).toBe(0);
      expect(rows?.[0]?.commits).toEqual([]);
      expect(rows?.[0]?.triggerSummary).toBeNull();
      expect(rows?.[0]?.topEvidence).toEqual({ events: [], signals: [] });
    });

    resolveNetwork({ status: "marked_updated", lastUpdatedAt: new Date().toISOString() });
    await waitFor(() => expect(result.current.isPending).toBe(false));
  });

  it("bumps lastDocUpdate to roughly now in the optimistic write", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const listKey = ["freshness", "pages", undefined, false];
    client.setQueryData<FreshnessItem[]>(listKey, [buildRow()]);

    mockApiPost.mockResolvedValue({
      status: "marked_updated",
      lastUpdatedAt: new Date().toISOString(),
    });

    const before = Date.now();
    const { result } = renderHook(() => useMarkPageUpdated(), { wrapper: wrap(client) });
    await act(async () => {
      result.current.mutate("page-1");
      await new Promise((r) => setTimeout(r, 0));
    });
    const after = Date.now();

    const rows = client.getQueryData<FreshnessItem[]>(listKey);
    const optimisticTs = new Date(rows![0]!.lastDocUpdate).getTime();
    // Within a generous window — the optimistic write runs in onMutate
    // which fires synchronously when mutate() is called.
    expect(optimisticTs).toBeGreaterThanOrEqual(before - 100);
    expect(optimisticTs).toBeLessThanOrEqual(after + 100);
  });

  it("does NOT touch other rows in the same list", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const listKey = ["freshness", "pages", undefined, false];
    const otherRow = buildRow({ id: "fs-2", pageId: "page-2", status: "red", staleDays: 7 });
    client.setQueryData<FreshnessItem[]>(listKey, [buildRow(), otherRow]);

    mockApiPost.mockResolvedValue({ status: "marked_updated", lastUpdatedAt: "x" });

    const { result } = renderHook(() => useMarkPageUpdated(), { wrapper: wrap(client) });
    await act(async () => {
      result.current.mutate("page-1");
      await new Promise((r) => setTimeout(r, 0));
    });

    const rows = client.getQueryData<FreshnessItem[]>(listKey);
    expect(rows?.[0]?.pageId).toBe("page-1");
    expect(rows?.[0]?.status).toBe("green");
    // Other row stays exactly as seeded.
    expect(rows?.[1]).toEqual(otherRow);
  });

  it("writes the optimistic update to EVERY cached list (filtered by score)", async () => {
    // Multiple filter combinations cache separately under TanStack's
    // queryKey scheme. The optimistic write must hit them all so the
    // user sees consistent state regardless of which filter view they're
    // looking at.
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const unfilteredKey = ["freshness", "pages", undefined, false];
    const staleKey = ["freshness", "pages", "stale", false];
    const driftingKey = ["freshness", "pages", "drifting", false];
    client.setQueryData<FreshnessItem[]>(unfilteredKey, [buildRow()]);
    client.setQueryData<FreshnessItem[]>(staleKey, [buildRow()]);
    client.setQueryData<FreshnessItem[]>(driftingKey, [buildRow()]);

    mockApiPost.mockResolvedValue({ status: "marked_updated", lastUpdatedAt: "x" });

    const { result } = renderHook(() => useMarkPageUpdated(), { wrapper: wrap(client) });
    await act(async () => {
      result.current.mutate("page-1");
      await new Promise((r) => setTimeout(r, 0));
    });

    for (const key of [unfilteredKey, staleKey, driftingKey]) {
      const rows = client.getQueryData<FreshnessItem[]>(key);
      expect(rows?.[0]?.status, `key=${JSON.stringify(key)}`).toBe("green");
    }
  });

  it("keeps draft pages as 'draft' (does NOT auto-promote drafts to green)", async () => {
    // A draft is a Confluence page in pre-publish state. Marking such
    // a page "updated" is semantically odd but the row's status should
    // continue to surface as 'draft' until the page is published, not
    // be force-flipped to green.
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const listKey = ["freshness", "pages", undefined, false];
    client.setQueryData<FreshnessItem[]>(listKey, [buildRow({ status: "draft" })]);

    mockApiPost.mockResolvedValue({ status: "marked_updated", lastUpdatedAt: "x" });

    const { result } = renderHook(() => useMarkPageUpdated(), { wrapper: wrap(client) });
    await act(async () => {
      result.current.mutate("page-1");
      await new Promise((r) => setTimeout(r, 0));
    });

    const rows = client.getQueryData<FreshnessItem[]>(listKey);
    expect(rows?.[0]?.status).toBe("draft");
    // But other optimistic fields (commits cleared, etc) still apply.
    expect(rows?.[0]?.commits).toEqual([]);
    expect(rows?.[0]?.staleDays).toBe(0);
  });

  it("rolls back to the snapshot when the network call REJECTS", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const listKey = ["freshness", "pages", undefined, false];
    const originalRow = buildRow();
    client.setQueryData<FreshnessItem[]>(listKey, [originalRow]);

    mockApiPost.mockRejectedValue(new Error("API down"));

    const { result } = renderHook(() => useMarkPageUpdated(), { wrapper: wrap(client) });
    await act(async () => {
      result.current.mutate("page-1");
      await new Promise((r) => setTimeout(r, 0));
    });
    await waitFor(() => expect(result.current.isError).toBe(true));

    const rows = client.getQueryData<FreshnessItem[]>(listKey);
    // Status, staleDays, commits, all restored.
    expect(rows?.[0]?.status).toBe(originalRow.status);
    expect(rows?.[0]?.staleDays).toBe(originalRow.staleDays);
    expect(rows?.[0]?.commits).toEqual(originalRow.commits);
    expect(rows?.[0]?.triggerSummary).toBe(originalRow.triggerSummary);
  });

  it("invalidates ['freshness'] in onSettled (so server eventually reconciles)", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    client.setQueryData<FreshnessItem[]>(["freshness", "pages", undefined, false], [buildRow()]);
    const invalidateSpy = vi.spyOn(client, "invalidateQueries");

    mockApiPost.mockResolvedValue({ status: "marked_updated", lastUpdatedAt: "x" });

    const { result } = renderHook(() => useMarkPageUpdated(), { wrapper: wrap(client) });
    await act(async () => {
      result.current.mutate("page-1");
      await new Promise((r) => setTimeout(r, 0));
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    const freshnessCalls = invalidateSpy.mock.calls.filter(
      (call) =>
        Array.isArray((call[0] as { queryKey?: unknown[] })?.queryKey) &&
        (call[0] as { queryKey: unknown[] }).queryKey[0] === "freshness",
    );
    expect(freshnessCalls.length).toBeGreaterThanOrEqual(1);
  });

  it("is a no-op on cache when the page isn't in any cached list (no crash)", async () => {
    // The mutation can be called from a row that's already off-screen
    // or from a stale cache. Optimistic write should silently skip
    // rather than throwing.
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    client.setQueryData<FreshnessItem[]>(
      ["freshness", "pages", undefined, false],
      [buildRow({ pageId: "page-OTHER" })],
    );

    mockApiPost.mockResolvedValue({ status: "marked_updated", lastUpdatedAt: "x" });

    const { result } = renderHook(() => useMarkPageUpdated(), { wrapper: wrap(client) });
    await act(async () => {
      result.current.mutate("page-NONEXISTENT");
      await new Promise((r) => setTimeout(r, 0));
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    // The unrelated row stays untouched — its status was 'red' from buildRow.
    const rows = client.getQueryData<FreshnessItem[]>(["freshness", "pages", undefined, false]);
    expect(rows?.[0]?.pageId).toBe("page-OTHER");
    expect(rows?.[0]?.status).toBe("red");
  });
});
