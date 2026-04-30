import { describe, it, expect, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";
import FreshnessTable from "../components/dashboard/FreshnessTable";
import type { FreshnessItem } from "../data/types";

type MockObserver = {
  trigger: (entries: Partial<IntersectionObserverEntry>[]) => void;
};

function mockObservers(): MockObserver[] {
  return (globalThis as unknown as { __mockIntersectionObservers: MockObserver[] }).__mockIntersectionObservers;
}

function makeItems(n: number): FreshnessItem[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `fs-${i}`,
    status: "green",
    pageTitle: `Page ${i}`,
    space: "API",
    repo: "acme/api",
    staleDays: 0,
    lastCodeChange: "2026-04-01T00:00:00Z",
    lastDocUpdate: "2026-04-01T00:00:00Z",
    confluenceUrl: "",
    commits: [],
    isAiGenerated: false,
    matchId: null,
    matchStatus: null,
  }));
}

function reviewStateFor(items: FreshnessItem[]): Record<string, "needs_review"> {
  return Object.fromEntries(items.map((i) => [i.id, "needs_review" as const]));
}

describe("FreshnessTable — pagination + virtualization", () => {
  beforeEach(() => {
    mockObservers().length = 0;
  });

  it("virtualizes the row list — far fewer DOM rows than input", () => {
    const data = makeItems(200);
    render(
      <FreshnessTable
        data={data}
        onRowClick={() => {}}
        reviewState={reviewStateFor(data)}
        onReviewStateChange={() => {}}
        onGenerate={() => {}}
        hasNextPage={false}
        fetchNextPage={() => {}}
        isFetchingNextPage={false}
      />,
    );
    const renderedRows = document.querySelectorAll("tr[data-index]");
    expect(renderedRows.length).toBeGreaterThan(0);
    expect(renderedRows.length).toBeLessThan(data.length);
  });

  it("calls fetchNextPage when sentinel intersects and hasNextPage is true", () => {
    const data = makeItems(50);
    const fetchNextPage = vi.fn();
    render(
      <FreshnessTable
        data={data}
        onRowClick={() => {}}
        reviewState={reviewStateFor(data)}
        onReviewStateChange={() => {}}
        onGenerate={() => {}}
        hasNextPage={true}
        fetchNextPage={fetchNextPage}
        isFetchingNextPage={false}
      />,
    );
    const observers = mockObservers();
    expect(observers.length).toBeGreaterThan(0);
    observers[observers.length - 1].trigger([{ isIntersecting: true }]);
    expect(fetchNextPage).toHaveBeenCalledTimes(1);
  });

  it("does not call fetchNextPage while isFetchingNextPage is true", () => {
    const data = makeItems(50);
    const fetchNextPage = vi.fn();
    render(
      <FreshnessTable
        data={data}
        onRowClick={() => {}}
        reviewState={reviewStateFor(data)}
        onReviewStateChange={() => {}}
        onGenerate={() => {}}
        hasNextPage={true}
        fetchNextPage={fetchNextPage}
        isFetchingNextPage={true}
      />,
    );
    const observers = mockObservers();
    observers[observers.length - 1].trigger([{ isIntersecting: true }]);
    expect(fetchNextPage).not.toHaveBeenCalled();
  });

  it("does not call fetchNextPage when hasNextPage is false", () => {
    const data = makeItems(50);
    const fetchNextPage = vi.fn();
    render(
      <FreshnessTable
        data={data}
        onRowClick={() => {}}
        reviewState={reviewStateFor(data)}
        onReviewStateChange={() => {}}
        onGenerate={() => {}}
        hasNextPage={false}
        fetchNextPage={fetchNextPage}
        isFetchingNextPage={false}
      />,
    );
    const observers = mockObservers();
    observers[observers.length - 1].trigger([{ isIntersecting: true }]);
    expect(fetchNextPage).not.toHaveBeenCalled();
  });
});
