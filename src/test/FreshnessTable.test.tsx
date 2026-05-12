import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";

import FreshnessTable from "../components/dashboard/FreshnessTable";
import { TooltipProvider } from "../components/ui/tooltip";
import type { FreshnessItem } from "../data/types";

// FreshnessTable is a presentational component — no backend hooks involved.
// We render it with fixture data and assert on the resulting DOM.

function makeItem(over: Partial<FreshnessItem> = {}): FreshnessItem {
  return {
    id: over.id ?? "fs-1",
    status: over.status ?? "yellow",
    pageTitle: over.pageTitle ?? "API Reference",
    space: over.space ?? "API",
    repo: over.repo ?? "acme/api-service",
    staleDays: over.staleDays ?? 12,
    lastCodeChange: over.lastCodeChange ?? "2026-04-15T00:00:00Z",
    lastDocUpdate: over.lastDocUpdate ?? "2026-04-03T00:00:00Z",
    confluenceUrl: over.confluenceUrl ?? "https://acme.atlassian.net/wiki/spaces/API/pages/123/Reference",
    commits: over.commits ?? [],
    serviceNodeId: over.serviceNodeId,
    isAiGenerated: over.isAiGenerated,
    matchId: over.matchId ?? null,
    matchStatus: over.matchStatus ?? null,
    transitionedAt: over.transitionedAt,
    matchConfidence: over.matchConfidence,
    triggerSummary: over.triggerSummary,
    topEvidence: over.topEvidence,
  };
}

interface RenderArgs {
  data?: FreshnessItem[];
  onRowClick?: ReturnType<typeof vi.fn>;
  onGenerate?: ReturnType<typeof vi.fn>;
}

function renderTable(args: RenderArgs = {}) {
  const onRowClick = args.onRowClick ?? vi.fn();
  const onGenerate = args.onGenerate ?? vi.fn();
  const data = args.data ?? [makeItem()];
  const result = render(
    <TooltipProvider>
      <FreshnessTable data={data} onRowClick={onRowClick} onGenerate={onGenerate} />
    </TooltipProvider>,
  );
  return { ...result, onRowClick, onGenerate, data };
}

describe("FreshnessTable — empty state", () => {
  it("renders the empty-state placeholder when no data is passed", () => {
    renderTable({ data: [] });
    expect(screen.getByText("No pages match your filters")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /clear all filters/i })).toBeInTheDocument();
  });

  it("renders no <tr> rows for items when data is empty (only the empty-state row)", () => {
    const { container } = renderTable({ data: [] });
    // Empty state is rendered as a single <tr> — assert the row count via tbody children.
    const tbody = container.querySelector("tbody");
    expect(tbody?.querySelectorAll("tr")).toHaveLength(1);
  });
});

describe("FreshnessTable — initial render (no pre-applied filters, after 925be14 + ffe2993)", () => {
  it("renders every passed item — no Triage default filter hides anything", () => {
    const data = [makeItem({ id: "a", pageTitle: "Page A" }), makeItem({ id: "b", pageTitle: "Page B" }), makeItem({ id: "c", pageTitle: "Page C" })];
    renderTable({ data });
    expect(screen.getByText("Page A")).toBeInTheDocument();
    expect(screen.getByText("Page B")).toBeInTheDocument();
    expect(screen.getByText("Page C")).toBeInTheDocument();
  });

  it("filter row contains Space / Repository / Team owner / Drift — no 'Triage' button", () => {
    renderTable({ data: [makeItem()] });
    expect(screen.getByRole("button", { name: /^Space$/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Repository$/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Team owner$/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Drift$/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Triage$/ })).not.toBeInTheDocument();
  });

  it("no row carries the opacity-50 fade class (the ffe2993 fix)", () => {
    const data = [makeItem({ id: "a" }), makeItem({ id: "b", status: "green" }), makeItem({ id: "c", status: "red" })];
    const { container } = renderTable({ data });
    const rows = container.querySelectorAll("tbody tr");
    expect(rows.length).toBe(3);
    for (const row of rows) {
      expect(row.className).not.toMatch(/\bopacity-50\b/);
    }
  });
});

describe("FreshnessTable — row interaction", () => {
  it("clicking a row invokes onRowClick with the item", () => {
    const item = makeItem({ id: "fs-clicked", pageTitle: "Clickable" });
    const { onRowClick } = renderTable({ data: [item] });
    fireEvent.click(screen.getByText("Clickable"));
    expect(onRowClick).toHaveBeenCalledWith(item);
  });

  it("typing in the search input filters rows by title", () => {
    const data = [
      makeItem({ id: "a", pageTitle: "Onboarding guide" }),
      makeItem({ id: "b", pageTitle: "Architecture overview" }),
      makeItem({ id: "c", pageTitle: "API reference" }),
    ];
    renderTable({ data });
    const searchInput = screen.getByPlaceholderText(/search/i);
    fireEvent.change(searchInput, { target: { value: "architecture" } });
    expect(screen.queryByText("Onboarding guide")).not.toBeInTheDocument();
    expect(screen.getByText("Architecture overview")).toBeInTheDocument();
    expect(screen.queryByText("API reference")).not.toBeInTheDocument();
  });
});

describe("FreshnessTable — RowActions cell (after 95786be)", () => {
  it("no_doc item: renders 'Generate doc' button — click invokes onGenerate", () => {
    const item = makeItem({ id: "nd", status: "no_doc", pageTitle: "Undoc service" });
    const { onGenerate } = renderTable({ data: [item] });
    const btn = screen.getByRole("button", { name: /generate doc/i });
    expect(btn).toBeInTheDocument();
    fireEvent.click(btn);
    expect(onGenerate).toHaveBeenCalledWith(item);
  });

  it("documented item with confluenceUrl: renders Edit pencil with /pages/edit-v2/ URL transform", () => {
    const item = makeItem({
      id: "doc",
      status: "yellow",
      confluenceUrl: "https://acme.atlassian.net/wiki/spaces/API/pages/123/Reference",
    });
    const { container } = renderTable({ data: [item] });
    // The pencil link uses the edit-v2 URL.
    const link = container.querySelector('a[target="_blank"][rel="noopener noreferrer"]');
    expect(link).toBeTruthy();
    expect(link!.getAttribute("href")).toBe(
      "https://acme.atlassian.net/wiki/spaces/API/pages/edit-v2/123/Reference",
    );
  });

  it("AI-generated draft: edit pencil is visible without the opacity-0 hover gate", () => {
    const item = makeItem({ id: "ai", status: "draft", isAiGenerated: true });
    const { container } = renderTable({ data: [item] });
    // The wrapping div around the pencil has different classes for AI drafts.
    // For AI: `flex items-center transition-opacity duration-150 ` (no opacity-0).
    // For non-AI: `... opacity-0 group-hover/row:opacity-100`.
    const link = container.querySelector('a[target="_blank"]') as HTMLAnchorElement;
    const wrapper = link.parentElement!;
    expect(wrapper.className).not.toMatch(/\bopacity-0\b/);
    expect(wrapper.className).not.toMatch(/group-hover\/row:opacity-100/);
  });

  it("non-AI doc with confluenceUrl: edit pencil wrapper IS hover-gated (opacity-0 by default)", () => {
    const item = makeItem({ id: "doc-noai", status: "yellow", isAiGenerated: false });
    const { container } = renderTable({ data: [item] });
    const link = container.querySelector('a[target="_blank"]') as HTMLAnchorElement;
    const wrapper = link.parentElement!;
    expect(wrapper.className).toMatch(/\bopacity-0\b/);
    expect(wrapper.className).toMatch(/group-hover\/row:opacity-100/);
  });

  it("documented item without a confluenceUrl: actions cell renders nothing", () => {
    const item = makeItem({ id: "no-url", status: "yellow", confluenceUrl: "" });
    const { container } = renderTable({ data: [item] });
    // No anchor element should be in the actions cell — RowActions returns null.
    const tbody = container.querySelector("tbody")!;
    expect(within(tbody).queryByRole("link")).not.toBeInTheDocument();
    // Generate-doc button is also absent (the no_doc branch is the only other path).
    expect(within(tbody).queryByRole("button", { name: /generate doc/i })).not.toBeInTheDocument();
  });
});

// S4.3 — "stale since" subtitle (sourced from DocFreshnessStateTransition).
describe("FreshnessTable — stale-since subtitle (S4.3)", () => {
  it("renders 'Stale since …' for red rows when transitionedAt is set", () => {
    const fiveDaysAgo = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();
    renderTable({ data: [makeItem({ status: "red", transitionedAt: fiveDaysAgo })] });
    const subtitle = screen.getByTestId("stale-since");
    expect(subtitle).toHaveTextContent(/^Stale since /);
  });

  it("renders 'Drifting since …' for yellow rows when transitionedAt is set", () => {
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    renderTable({ data: [makeItem({ status: "yellow", transitionedAt: twoDaysAgo })] });
    expect(screen.getByTestId("stale-since")).toHaveTextContent(/^Drifting since /);
  });

  it("renders nothing for fresh rows (no meaningful 'since' to report)", () => {
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    renderTable({ data: [makeItem({ status: "green", transitionedAt: twoDaysAgo })] });
    expect(screen.queryByTestId("stale-since")).not.toBeInTheDocument();
  });

  it("renders nothing when transitionedAt is null (fallback — won't lie)", () => {
    renderTable({ data: [makeItem({ status: "red", transitionedAt: null })] });
    expect(screen.queryByTestId("stale-since")).not.toBeInTheDocument();
  });
});

// S4.5 — trigger one-liner under page title.
describe("FreshnessTable — trigger one-liner (S4.5)", () => {
  it("renders triggerSummary verbatim under the page title when present", () => {
    renderTable({
      data: [makeItem({ pageTitle: "Widgets API", triggerSummary: "endpoint_removed at GET /widgets (+2 more)" })],
    });
    const sub = screen.getByTestId("trigger-summary");
    expect(sub).toHaveTextContent("endpoint_removed at GET /widgets (+2 more)");
  });

  it("renders no subtitle when triggerSummary is null", () => {
    renderTable({ data: [makeItem({ triggerSummary: null })] });
    expect(screen.queryByTestId("trigger-summary")).not.toBeInTheDocument();
  });

  it("renders no subtitle when triggerSummary is the empty string (defensive)", () => {
    renderTable({ data: [makeItem({ triggerSummary: "" })] });
    expect(screen.queryByTestId("trigger-summary")).not.toBeInTheDocument();
  });
});
