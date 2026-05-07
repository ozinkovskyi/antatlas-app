import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import SummaryBar from "../components/dashboard/SummaryBar";

vi.mock("@/hooks/useFreshness", () => ({
  isMockFreshness: () => false,
}));

function renderBar(props: Partial<React.ComponentProps<typeof SummaryBar>> = {}) {
  return render(
    <MemoryRouter>
      <SummaryBar
        counts={{ green: 0, yellow: 0, red: 0, draft: 0 }}
        activeFilter={null}
        onFilter={() => {}}
        totalPages={0}
        totalSpaces={0}
        needsReviewCount={14}
        undocumentedCount={0}
        {...props}
      />
    </MemoryRouter>,
  );
}

describe("SummaryBar — needs review badge", () => {
  it("renders the count next to 'need review'", () => {
    renderBar();
    const link = screen.getByTestId("needs-review-link");
    expect(link.textContent).toMatch(/14\s*need review/i);
  });

  it("links to the Review Queue's Open tab", () => {
    renderBar();
    const link = screen.getByTestId("needs-review-link");
    expect(link.getAttribute("href")).toBe("/dashboard/review?status=open");
  });

  it("still renders the link with a zero count", () => {
    renderBar({ needsReviewCount: 0 });
    const link = screen.getByTestId("needs-review-link");
    expect(link.textContent).toMatch(/0\s*need review/i);
    expect(link.getAttribute("href")).toBe("/dashboard/review?status=open");
  });

  it("undocumented pill is a link to the dedicated /dashboard/coverage-gaps page", () => {
    const onFilter = vi.fn();
    renderBar({ undocumentedCount: 3, onFilter });
    const link = screen.getByTestId("undocumented-link");
    expect(link.tagName).toBe("A");
    expect(link.textContent).toMatch(/3\s*coverage gaps/i);
    expect(link.getAttribute("href")).toBe("/dashboard/coverage-gaps");
    // No callback fires — undocumented is a navigation target now, not a filter.
    expect(onFilter).not.toHaveBeenCalled();
  });

  it("undocumented pill is hidden when count is zero (no empty pill clutter)", () => {
    renderBar({ undocumentedCount: 0 });
    expect(screen.queryByTestId("undocumented-link")).not.toBeInTheDocument();
  });

  it("undocumented pill renders 'coverage gap' (singular) when count is exactly 1", () => {
    // The singular/plural toggle is a typo-prone one-liner — pin both
    // sides so a refactor that breaks one doesn't ship silently.
    renderBar({ undocumentedCount: 1 });
    const link = screen.getByTestId("undocumented-link");
    // Singular literal — the regex is anchored to "gap" not followed by 's'
    // so "coverage gaps" can't slip through and pass.
    expect(link.textContent).toMatch(/1\s*coverage gap(?!s)/i);
  });
});
