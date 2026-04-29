import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import SummaryBar from "../components/dashboard/SummaryBar";

vi.mock("@/hooks/useFreshness", () => ({
  isMockFreshness: false,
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

  it("links to the Review Queue's needs_review tab", () => {
    renderBar();
    const link = screen.getByTestId("needs-review-link");
    expect(link.getAttribute("href")).toBe("/dashboard/review?status=needs_review");
  });

  it("still renders the link with a zero count", () => {
    renderBar({ needsReviewCount: 0 });
    const link = screen.getByTestId("needs-review-link");
    expect(link.textContent).toMatch(/0\s*need review/i);
    expect(link.getAttribute("href")).toBe("/dashboard/review?status=needs_review");
  });

  it("undocumented pill remains a button (not a link) and uses the filter callback", () => {
    const onFilter = vi.fn();
    renderBar({ undocumentedCount: 3, onFilter });
    const button = screen.getByRole("button", { name: /3\s*undocumented/i });
    expect(button.tagName).toBe("BUTTON");
    button.click();
    expect(onFilter).toHaveBeenCalledWith("no_doc");
  });
});
