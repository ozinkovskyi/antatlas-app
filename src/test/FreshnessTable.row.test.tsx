import { describe, it, expect, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import FreshnessTable from "../components/dashboard/FreshnessTable";
import type { FreshnessItem } from "../data/types";

type MockObserver = {
  trigger: (entries: Partial<IntersectionObserverEntry>[]) => void;
};

function mockObservers(): MockObserver[] {
  return (globalThis as unknown as { __mockIntersectionObservers: MockObserver[] }).__mockIntersectionObservers;
}

function makeItem(overrides: Partial<FreshnessItem>): FreshnessItem {
  return {
    id: "fs-1",
    status: "yellow",
    pageTitle: "Auth API Reference",
    space: "API",
    repo: "acme/api",
    staleDays: 12,
    lastCodeChange: "2026-04-01T00:00:00Z",
    lastDocUpdate: "2026-03-19T00:00:00Z",
    confluenceUrl: "",
    commits: [],
    isAiGenerated: false,
    matchId: null,
    matchStatus: null,
    reason: "Doc is 12 day(s) behind repo+spec change",
    ...overrides,
  };
}

function renderTable(items: FreshnessItem[]) {
  return render(
    <FreshnessTable
      data={items}
      onRowClick={() => {}}
      reviewState={Object.fromEntries(items.map((i) => [i.id, "needs_review" as const]))}
      onReviewStateChange={() => {}}
      onGenerate={() => {}}
      hasNextPage={false}
      fetchNextPage={() => {}}
      isFetchingNextPage={false}
    />,
  );
}

describe("FreshnessTable — inline reason subtitle (Story 1.5)", () => {
  beforeEach(() => {
    mockObservers().length = 0;
  });

  it("renders the reason as a subtitle on a drifting (yellow) row", () => {
    renderTable([makeItem({ status: "yellow", reason: "Doc is 12 day(s) behind repo+spec change" })]);
    expect(screen.getByText("Doc is 12 day(s) behind repo+spec change")).toBeInTheDocument();
  });

  it("suppresses the reason on a fresh (green) row even when reason is set", () => {
    renderTable([
      makeItem({
        id: "fs-fresh",
        status: "green",
        reason: "Fresh — within window",
      }),
    ]);
    expect(screen.queryByText("Fresh — within window")).not.toBeInTheDocument();
  });

  it("renders no subtitle when reason is null on a non-fresh row", () => {
    const { container } = renderTable([makeItem({ status: "red", reason: null })]);
    // Page title still renders; no muted-foreground subtitle anywhere in the row.
    expect(screen.getByText("Auth API Reference")).toBeInTheDocument();
    const subtitles = container.querySelectorAll("span.text-muted-foreground.truncate");
    // The page-title cell adds a subtitle ONLY when reason is set + non-fresh;
    // any text-muted-foreground.truncate spans here belong to other columns
    // (e.g. repo). The reason subtitle uses text-xs.text-muted-foreground.truncate,
    // so assert no such span exists with sibling page-title text.
    subtitles.forEach((el) => {
      expect(el.textContent).not.toMatch(/behind repo/i);
    });
  });
});
