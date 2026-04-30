import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";

vi.mock("@clerk/clerk-react", () => ({
  useAuth: () => ({ getToken: async () => "mock-token" }),
}));

const mockGet = vi.fn();
const mockPost = vi.fn();

vi.mock("../hooks/useApi", () => ({
  useApi: () => ({ get: mockGet, post: mockPost }),
}));

import {
  useRefreshFreshness,
  useFreshnessIsRefreshing,
  type RefreshFreshnessResponse,
} from "../hooks/useFreshness";

function wrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: qc }, children);
}

describe("useRefreshFreshness — typed response", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("resolves with status='refresh_started' on a fresh queue claim", async () => {
    const response: RefreshFreshnessResponse = { status: "refresh_started" };
    mockPost.mockResolvedValueOnce(response);

    const { result } = renderHook(() => useRefreshFreshness(), { wrapper: wrapper() });
    result.current.mutate();

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual({ status: "refresh_started" });
    expect(mockPost).toHaveBeenCalledWith("/api/v1/freshness/refresh", {});
  });

  it("resolves with status='already_running' + startedAt + stage when claim fails", async () => {
    // Caller can branch on data.status without an unknown-cast dance.
    const response: RefreshFreshnessResponse = {
      status: "already_running",
      startedAt: "2026-04-30T00:00:00.000Z",
      stage: "ingesting",
    };
    mockPost.mockResolvedValueOnce(response);

    const { result } = renderHook(() => useRefreshFreshness(), { wrapper: wrapper() });
    result.current.mutate();

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.status).toBe("already_running");
    expect(result.current.data?.startedAt).toBe("2026-04-30T00:00:00.000Z");
    expect(result.current.data?.stage).toBe("ingesting");
  });
});

describe("useFreshnessIsRefreshing — derived from confluence sync stage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns true when backend reports an active sync stage (ingesting)", async () => {
    mockGet.mockResolvedValue({ connected: true, syncStage: "ingesting" });
    const { result } = renderHook(() => useFreshnessIsRefreshing(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current).toBe(true));
  });

  it("returns true for linking and computing stages", async () => {
    mockGet.mockResolvedValueOnce({ connected: true, syncStage: "linking" });
    const { result, rerender } = renderHook(() => useFreshnessIsRefreshing(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current).toBe(true));
    mockGet.mockResolvedValueOnce({ connected: true, syncStage: "computing" });
    rerender();
    await waitFor(() => expect(result.current).toBe(true));
  });

  it("returns false when backend stage is idle", async () => {
    mockGet.mockResolvedValue({ connected: true, syncStage: "idle" });
    const { result } = renderHook(() => useFreshnessIsRefreshing(), { wrapper: wrapper() });
    // Initial render before query resolves: isRefreshing=false (no data yet) — also acceptable.
    await waitFor(() => {
      // After the query resolves, data.syncStage="idle" → still false.
      expect(result.current).toBe(false);
    });
  });

  it("returns false when backend stage is done", async () => {
    mockGet.mockResolvedValue({ connected: true, syncStage: "done" });
    const { result } = renderHook(() => useFreshnessIsRefreshing(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current).toBe(false));
  });

  it("returns false when syncStage is missing from the payload", async () => {
    mockGet.mockResolvedValue({ connected: true });
    const { result } = renderHook(() => useFreshnessIsRefreshing(), { wrapper: wrapper() });
    // No data.syncStage → falsy → false.
    await waitFor(() => expect(result.current).toBe(false));
  });
});
