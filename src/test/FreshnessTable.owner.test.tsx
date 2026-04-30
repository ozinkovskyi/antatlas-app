import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import FreshnessTable from "../components/dashboard/FreshnessTable";
import type { FreshnessItem } from "../data/types";

function makeItem(overrides: Partial<FreshnessItem>): FreshnessItem {
  return {
    id: "fs-1",
    status: "yellow",
    pageTitle: "API Reference",
    space: "API",
    repo: "acme/api",
    staleDays: 12,
    lastCodeChange: "2026-04-01T00:00:00Z",
    lastDocUpdate: "2026-03-20T00:00:00Z",
    confluenceUrl: "https://acme.atlassian.net/wiki/spaces/API/pages/cf-1",
    commits: [],
    isAiGenerated: false,
    matchId: "match-1",
    matchStatus: "auto_linked",
    ...overrides,
  };
}

function renderTable(item: FreshnessItem) {
  return render(
    <FreshnessTable
      data={[item]}
      onRowClick={() => {}}
      reviewState={{ [item.id]: "needs_review" }}
      onReviewStateChange={() => {}}
      onGenerate={() => {}}
    />,
  );
}

describe("FreshnessTable — Owner column branches", () => {
  it("covered: renders the comma-separated team list", () => {
    renderTable(
      makeItem({
        id: "fs-covered",
        ownerTeams: ["@acme/web", "@acme/api"],
        codeownersStatus: "covered",
      }),
    );
    expect(screen.getByText("@acme/api, @acme/web")).toBeInTheDocument();
    expect(screen.queryByText("No owner match")).not.toBeInTheDocument();
  });

  it("no_match: renders muted dot + 'No owner match'", () => {
    renderTable(
      makeItem({
        id: "fs-no-match",
        ownerTeams: [],
        codeownersStatus: "no_match",
      }),
    );
    expect(screen.getByText("No owner match")).toBeInTheDocument();
    expect(screen.getByTitle(/CODEOWNERS exists but covers no linked code path/i)).toBeInTheDocument();
  });

  it("no_codeowners_file: renders em-dash with tooltip", () => {
    renderTable(
      makeItem({
        id: "fs-no-file",
        ownerTeams: [],
        codeownersStatus: "no_codeowners_file",
      }),
    );
    expect(screen.getByTitle(/No CODEOWNERS file in this repo/i)).toBeInTheDocument();
    expect(screen.queryByText("No owner match")).not.toBeInTheDocument();
  });

  it("undefined codeownersStatus + empty teams: back-compat fallback to em-dash", () => {
    renderTable(
      makeItem({
        id: "fs-legacy",
        ownerTeams: [],
        codeownersStatus: undefined,
      }),
    );
    expect(screen.getByTitle(/No CODEOWNERS file in this repo/i)).toBeInTheDocument();
    expect(screen.queryByText("No owner match")).not.toBeInTheDocument();
  });
});
