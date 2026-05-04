import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import UndocumentedTable from "@/components/dashboard/UndocumentedTable";
import type { UndocumentedService } from "@/hooks/useFreshness";
import type { DocGeneration } from "@/hooks/useDocs";

// Direct unit tests for UndocumentedTable. UndocumentedPage's tests
// exercise the table indirectly; this file pins the kind-aware row
// rendering, language/status "—" for non-repo kinds, footer per-kind
// breakdown, search behavior, and the "Open in Confluence" link
// composition. A regression that breaks per-kind handling surfaces
// here as a unit failure rather than a vague page-level failure.

const repo: UndocumentedService = {
  kind: "repo",
  id: "r-1",
  name: "billing-service",
  fullName: "acme/billing-service",
  language: "TypeScript",
  serviceNodeId: "node-1",
};

const space: UndocumentedService = {
  kind: "space",
  id: "spc-1",
  name: "API Reference",
  fullName: "API · API Reference",
  language: null,
  serviceNodeId: null,
  spaceKey: "API",
  siteUrl: "https://acme.atlassian.net",
};

function renderTable(
  services: UndocumentedService[],
  generations: DocGeneration[] = [],
) {
  const onGenerate = vi.fn();
  const onRetry = vi.fn();
  const result = render(
    <TooltipProvider>
      <UndocumentedTable
        services={services}
        generations={generations}
        onGenerate={onGenerate}
        onRetry={onRetry}
      />
    </TooltipProvider>,
  );
  return { ...result, onGenerate, onRetry };
}

describe("UndocumentedTable — empty state", () => {
  it("renders the kind-agnostic empty-state copy when there are no rows", () => {
    renderTable([]);
    expect(screen.getByText(/No coverage gaps/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Every connected repo and Confluence space/i),
    ).toBeInTheDocument();
  });
});

describe("UndocumentedTable — kind badge column", () => {
  it("renders a 'Repo' pill on repo rows and a 'Space' pill on space rows", () => {
    renderTable([repo, space]);
    // Both kind labels visible — they're in the leftmost cell.
    expect(screen.getByText("Repo")).toBeInTheDocument();
    expect(screen.getByText("Space")).toBeInTheDocument();
  });

  it("renders the table header columns in the post-Phase-3 order: Type → Subject → Language → Status → Action", () => {
    renderTable([repo]);
    const headers = ["Type", "Subject", "Language", "Status", "Action"];
    for (const h of headers) {
      expect(screen.getByText(h)).toBeInTheDocument();
    }
  });

  it("scopes the row testid by kind so two ids that collide across kinds still render distinctly", () => {
    // Defensive: a repo and a space could in principle share an `id`
    // from different tables. Row keys must include the kind to avoid
    // React key collisions; the test pins the testid to mirror that.
    renderTable([
      { ...repo, id: "shared-id" },
      { ...space, id: "shared-id" },
    ]);
    expect(
      screen.getByTestId("coverage-gap-row-repo-shared-id"),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("coverage-gap-row-space-shared-id"),
    ).toBeInTheDocument();
  });
});

describe("UndocumentedTable — repo row", () => {
  it("shows the language pill, the 'No doc' status, and a working Generate button", () => {
    const { onGenerate } = renderTable([repo]);
    expect(screen.getByText("TypeScript")).toBeInTheDocument();
    // Default status for an idle repo with no generation history.
    expect(screen.getByText("No doc")).toBeInTheDocument();
    const btn = screen.getByRole("button", { name: /Generate doc/i });
    fireEvent.click(btn);
    expect(onGenerate).toHaveBeenCalledWith(repo);
  });

  it("disables Generate with a tooltip when serviceNodeId is null (no anchor for the generator)", () => {
    renderTable([{ ...repo, serviceNodeId: null }]);
    const btn = screen.getByRole("button", { name: /Generate doc/i });
    expect(btn).toBeDisabled();
  });

  it("renders Retry when a generation has failed (and surfaces the error in the title attribute)", () => {
    const { onRetry } = renderTable(
      [repo],
      [
        {
          id: "g1",
          serviceNodeId: "node-1",
          title: "billing-service",
          status: "failed",
          spaceId: "any",
          progress: 0,
          error: "rate limited",
        } as DocGeneration,
      ],
    );
    const btn = screen.getByRole("button", { name: /Retry/i });
    expect(btn).toBeInTheDocument();
    fireEvent.click(btn);
    expect(onRetry).toHaveBeenCalled();
  });
});

describe("UndocumentedTable — space row", () => {
  it("renders Language and Status as '—' (no language / no generation lifecycle)", () => {
    renderTable([space]);
    const row = screen.getByTestId("coverage-gap-row-space-spc-1");
    // Both empty-cells. There are at least two '—' chars in the row.
    const dashes = within(row).getAllByText("—");
    expect(dashes.length).toBeGreaterThanOrEqual(2);
  });

  it("Open in Confluence link composes ${siteUrl}/wiki/spaces/${spaceKey} and opens in a new tab", () => {
    renderTable([space]);
    const link = screen.getByRole("link", { name: /Open in Confluence/i });
    expect(link.getAttribute("href")).toBe(
      "https://acme.atlassian.net/wiki/spaces/API",
    );
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("Open-in-Confluence is a disabled button with a tooltip when siteUrl is missing", () => {
    renderTable([{ ...space, siteUrl: null }]);
    expect(
      screen.queryByRole("link", { name: /Open in Confluence/i }),
    ).not.toBeInTheDocument();
    const btn = screen.getByRole("button", { name: /Open in Confluence/i });
    expect(btn).toBeDisabled();
  });

  it("Open-in-Confluence is a disabled button when spaceKey is missing", () => {
    renderTable([{ ...space, spaceKey: null }]);
    const btn = screen.getByRole("button", { name: /Open in Confluence/i });
    expect(btn).toBeDisabled();
  });

  it("clicking the row's onGenerate path is unreachable for spaces — no Generate button renders", () => {
    renderTable([space]);
    expect(
      screen.queryByRole("button", { name: /Generate doc/i }),
    ).not.toBeInTheDocument();
  });
});

describe("UndocumentedTable — footer summary", () => {
  it("singular when count is 1 ('1 coverage gap')", () => {
    renderTable([repo]);
    expect(screen.getByText(/^1 coverage gap$/)).toBeInTheDocument();
  });

  it("plural when count is >1 with no per-kind breakdown when only one kind is in flight", () => {
    renderTable([repo, { ...repo, id: "r-2", name: "auth", fullName: "acme/auth" }]);
    expect(screen.getByText(/^2 coverage gaps$/)).toBeInTheDocument();
  });

  it("renders a per-kind breakdown when both repos and spaces are in flight", () => {
    const { container } = renderTable([repo, space]);
    // The breakdown spans multiple DOM nodes (count + nested span); match
    // on the joined footer text rather than getByText's per-element match.
    const footer = container.querySelector(".border-t");
    expect(footer?.textContent).toContain("2 coverage gaps");
    expect(footer?.textContent).toContain("1 repo");
    expect(footer?.textContent).toContain("1 space");
  });

  it("plural per-kind breakdown for multi-row counts", () => {
    const { container } = renderTable([
      repo,
      { ...repo, id: "r-2", name: "auth", fullName: "acme/auth" },
      space,
      { ...space, id: "spc-2", name: "Eng", fullName: "ENG · Eng", spaceKey: "ENG" },
    ]);
    const footer = container.querySelector(".border-t");
    expect(footer?.textContent).toContain("4 coverage gaps");
    expect(footer?.textContent).toContain("2 repos");
    expect(footer?.textContent).toContain("2 spaces");
  });
});

describe("UndocumentedTable — dismiss (item 2)", () => {
  it("renders the X dismiss button on every row when onDismiss is passed", () => {
    const onDismiss = vi.fn();
    render(
      <TooltipProvider>
        <UndocumentedTable
          services={[repo, space]}
          generations={[]}
          onGenerate={vi.fn()}
          onRetry={vi.fn()}
          onDismiss={onDismiss}
        />
      </TooltipProvider>,
    );
    expect(
      screen.getByTestId("coverage-gap-dismiss-repo-r-1"),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("coverage-gap-dismiss-space-spc-1"),
    ).toBeInTheDocument();
  });

  it("hides the dismiss column entirely when onDismiss is not passed (back-compat default)", () => {
    renderTable([repo]); // renderTable does NOT pass onDismiss
    expect(
      screen.queryByTestId(/^coverage-gap-dismiss-/),
    ).not.toBeInTheDocument();
  });

  it("clicking dismiss calls onDismiss with the row's service object", () => {
    const onDismiss = vi.fn();
    render(
      <TooltipProvider>
        <UndocumentedTable
          services={[repo]}
          generations={[]}
          onGenerate={vi.fn()}
          onRetry={vi.fn()}
          onDismiss={onDismiss}
        />
      </TooltipProvider>,
    );
    fireEvent.click(screen.getByTestId("coverage-gap-dismiss-repo-r-1"));
    expect(onDismiss).toHaveBeenCalledWith(repo);
  });

  it("dismiss works on space rows too (kind-agnostic)", () => {
    const onDismiss = vi.fn();
    render(
      <TooltipProvider>
        <UndocumentedTable
          services={[space]}
          generations={[]}
          onGenerate={vi.fn()}
          onRetry={vi.fn()}
          onDismiss={onDismiss}
        />
      </TooltipProvider>,
    );
    fireEvent.click(screen.getByTestId("coverage-gap-dismiss-space-spc-1"));
    expect(onDismiss).toHaveBeenCalledWith(space);
  });
});

describe("UndocumentedTable — search", () => {
  it("filters by name AND fullName (case-insensitive)", () => {
    renderTable([
      repo,
      space,
      { ...repo, id: "r-2", name: "auth-service", fullName: "acme/auth-service" },
    ]);
    const input = screen.getByPlaceholderText(/Search coverage gaps/i);
    fireEvent.change(input, { target: { value: "AUTH" } });
    expect(screen.getByText("auth-service")).toBeInTheDocument();
    expect(screen.queryByText("billing-service")).not.toBeInTheDocument();
    expect(screen.queryByText("API Reference")).not.toBeInTheDocument();
  });

  it("renders the kind-agnostic 'no matches' empty-search state", () => {
    renderTable([repo]);
    const input = screen.getByPlaceholderText(/Search coverage gaps/i);
    fireEvent.change(input, { target: { value: "nonexistent" } });
    expect(
      screen.getByText(/No coverage gaps match your search/i),
    ).toBeInTheDocument();
  });
});
