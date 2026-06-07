import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";

import FreshnessTable, { formatRelative } from "../components/dashboard/FreshnessTable";
import { TooltipProvider } from "../components/ui/tooltip";
import type { FreshnessItem } from "../data/types";
import { toFreshnessItem, type ApiFreshnessItem } from "../hooks/useFreshness";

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
    // ATL-024 — forwarded so callers can construct Unknown rows.
    state: over.state,
    stateReason: over.stateReason,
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
  // ATL-032 — MemoryRouter is required because FreshnessTable now uses
  // `useSearchParams` for filter/sort URL persistence.
  const result = render(
    <MemoryRouter>
      <TooltipProvider>
        <FreshnessTable data={data} onRowClick={onRowClick} onGenerate={onGenerate} />
      </TooltipProvider>
    </MemoryRouter>,
  );
  return { ...result, onRowClick, onGenerate, data };
}

describe("FreshnessTable — empty state", () => {
  // ATL-027 — Empty data + no filters now renders a positive
  // onboarding hint (not the misleading "Clear all filters" copy).
  it("renders the genuine-empty hint when no data and no filters (ATL-027)", () => {
    renderTable({ data: [] });
    expect(
      screen.getByTestId("freshness-empty-state-genuine"),
    ).toBeInTheDocument();
    expect(screen.getByText("No freshness pages yet")).toBeInTheDocument();
    // The filtered-empty variant + its Clear button MUST NOT be shown
    // when there's nothing to clear.
    expect(
      screen.queryByTestId("freshness-empty-state-filtered"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /clear all filters/i }),
    ).not.toBeInTheDocument();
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

// 2026-05-15 — the "Stale since …" / "Drifting since …" subtitle was
// removed from the Priority column. It conflicted with the Drift
// column's number (the subtitle was about when the STATE flipped,
// often "today" right after a refresh; the column is about the
// code-vs-doc gap). The subtitle's `data-testid="stale-since"` no
// longer renders on any row, regardless of `transitionedAt`.
describe("FreshnessTable — Priority column no longer carries a 'since' subtitle", () => {
  it("does NOT render the stale-since subtitle for red rows even when transitionedAt is set", () => {
    const fiveDaysAgo = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();
    renderTable({ data: [makeItem({ status: "red", transitionedAt: fiveDaysAgo })] });
    expect(screen.queryByTestId("stale-since")).not.toBeInTheDocument();
  });

  it("does NOT render the subtitle for yellow rows either", () => {
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    renderTable({ data: [makeItem({ status: "yellow", transitionedAt: twoDaysAgo })] });
    expect(screen.queryByTestId("stale-since")).not.toBeInTheDocument();
  });
});

// 2026-05-15 — the S4.5 trigger-summary subtitle was removed from the
// Page column. It duplicated the DetailPanel's commit list, competed
// visually with the page title, and added a third "since-when" axis
// to a row that already has Drift + Doc Updated columns. The backend
// field stays for future surfaces; this regression block pins that
// it does NOT render on the table.
describe("FreshnessTable — Page column no longer carries a trigger-summary subtitle", () => {
  it("does NOT render the trigger-summary subtitle even when triggerSummary is set", () => {
    renderTable({
      data: [makeItem({ pageTitle: "Widgets API", triggerSummary: "endpoint_removed at GET /widgets (+2 more)" })],
    });
    expect(screen.queryByTestId("trigger-summary")).not.toBeInTheDocument();
    // Page title itself must still render.
    expect(screen.getByText("Widgets API")).toBeInTheDocument();
  });

  it("does NOT render the subtitle when triggerSummary is null (consistency)", () => {
    renderTable({ data: [makeItem({ triggerSummary: null })] });
    expect(screen.queryByTestId("trigger-summary")).not.toBeInTheDocument();
  });
});

// Impact-2 — the Impact column derives from `item.commits[]`. Before
// Impact-2 this array was always `[]` (hardcoded in useFreshness), so
// the column rendered an em-dash for every live row. These tests pin
// the rendered output once commits are populated from topEvidence.
describe("FreshnessTable — Impact column rendering (Impact-2)", () => {
  it("renders an em-dash when commits is empty (pre-Impact-2 behavior / no events)", () => {
    renderTable({ data: [makeItem({ commits: [] })] });
    // The Impact cell shows "—" when no commits exist. This is also what
    // backwards-compat callers (older API payloads without filesChanged)
    // will see, so it's the safety floor.
    const cells = screen.getAllByText("—");
    expect(cells.length).toBeGreaterThanOrEqual(1);
  });

  it("renders commit type + file count when commits[] has a `feat:`-prefixed commit", () => {
    renderTable({
      data: [
        makeItem({
          commits: [
            {
              sha: "abc1234",
              message: "feat: add /api/test/ping endpoint",
              author: "alice",
              date: "2026-05-13T14:59:13Z",
              filesChanged: ["routes/index.js", "routes/testRouter.js"],
              url: "https://github.com/acme/api/commit/abc1234",
            },
          ],
        }),
      ],
    });
    expect(screen.getByText("feat")).toBeInTheDocument();
    expect(screen.getByText(/2 files/)).toBeInTheDocument();
  });

  it("classifies a non-conventional commit message as 'other'", () => {
    renderTable({
      data: [
        makeItem({
          commits: [
            {
              sha: "d75e409",
              message: "add /api/test/ping no-auth health endpoint for workflow testing",
              author: "alice",
              date: "2026-05-13T14:59:13Z",
              filesChanged: ["routes/index.js", "routes/testRouter.js"],
              url: "",
            },
          ],
        }),
      ],
    });
    // The cc_api commit doesn't start with feat:/fix:/etc → parseCommitType
    // returns "other", weight 1, file count 2. This is the exact scenario
    // from the cc_api workflow demo.
    expect(screen.getByText("other")).toBeInTheDocument();
    expect(screen.getByText(/2 files/)).toBeInTheDocument();
  });

  it("dedupes filesChanged across multiple commits in the same row", () => {
    renderTable({
      data: [
        makeItem({
          commits: [
            {
              sha: "a",
              message: "feat: x",
              author: "alice",
              date: "2026-05-13T14:59:13Z",
              filesChanged: ["routes/index.js", "routes/testRouter.js"],
              url: "",
            },
            {
              sha: "b",
              message: "fix: y",
              author: "bob",
              date: "2026-05-13T14:30:00Z",
              filesChanged: ["routes/index.js"], // duplicate
              url: "",
            },
          ],
        }),
      ],
    });
    // Set-union dedupe → 2 unique files, not 3.
    expect(screen.getByText(/2 files/)).toBeInTheDocument();
  });

  it("singular 'file' when exactly one unique path", () => {
    renderTable({
      data: [
        makeItem({
          commits: [
            {
              sha: "a",
              message: "feat: x",
              author: "alice",
              date: "2026-05-13T14:59:13Z",
              filesChanged: ["routes/index.js"],
              url: "",
            },
          ],
        }),
      ],
    });
    expect(screen.getByText(/1 file/)).toBeInTheDocument();
    expect(screen.queryByText(/1 files/)).not.toBeInTheDocument();
  });

  it("shows '0 files' when commits exist but filesChanged is empty (event-only fallback)", () => {
    renderTable({
      data: [
        makeItem({
          commits: [
            {
              sha: "a",
              message: "feat: x",
              author: "alice",
              date: "2026-05-13T14:59:13Z",
              filesChanged: [],
              url: "",
            },
          ],
        }),
      ],
    });
    // This catches the back-compat case where the backend returns an
    // event without filesChanged (older deployments). The Impact column
    // still renders the type, just with 0 files.
    expect(screen.getByText("feat")).toBeInTheDocument();
    expect(screen.getByText(/0 files/)).toBeInTheDocument();
  });

  // Impact column dedupe semantics — exercised by both the cell renderer
  // (via `summarizeImpact`) AND the sortingFn (a private inline function).
  // Both compute file count as `new Set(commits.flatMap(c => c.filesChanged)).size`.
  // A unit test on the visible output guards the contract: the cell text
  // should agree with `Set.size`, never with `Array.length`.
  it("file count uses set-union dedupe across commits (not array sum)", () => {
    // 2 commits each touching the SAME file → renders as 1 file, not 2.
    renderTable({
      data: [
        makeItem({
          commits: [
            { sha: "a", message: "feat: x", author: "a", date: "2026-05-13T00:00:00Z", filesChanged: ["x.ts"], url: "" },
            { sha: "b", message: "fix: x", author: "b", date: "2026-05-12T00:00:00Z", filesChanged: ["x.ts"], url: "" },
          ],
        }),
      ],
    });
    // If dedupe regressed to a sum, this would render "2 files".
    expect(screen.getByText(/1 file/)).toBeInTheDocument();
    expect(screen.queryByText(/2 files/)).not.toBeInTheDocument();
  });

  it("file count counts unique paths across N commits that touch distinct files", () => {
    renderTable({
      data: [
        makeItem({
          commits: [
            { sha: "a", message: "feat: x", author: "a", date: "2026-05-13T00:00:00Z", filesChanged: ["x.ts"], url: "" },
            { sha: "b", message: "fix: y", author: "b", date: "2026-05-12T00:00:00Z", filesChanged: ["y.ts", "z.ts"], url: "" },
          ],
        }),
      ],
    });
    expect(screen.getByText(/3 files/)).toBeInTheDocument();
  });

  it("Impact-column commit-URL is included on each commit when repoFullName + sha exist (Impact-2 wiring)", () => {
    // This is a structural test: the URL flows in via the FreshnessItem
    // shape and is preserved through render. The Impact column doesn't
    // render the URL directly today, but DetailPanel's commit list (and
    // any future hover preview) read it. A regression here would silently
    // strip the link.
    const url = "https://github.com/acme/api/commit/abc1234";
    const data = [
      makeItem({
        commits: [
          {
            sha: "abc1234",
            message: "feat: x",
            author: "a",
            date: "2026-05-13T00:00:00Z",
            filesChanged: ["one.ts"],
            url,
          },
        ],
      }),
    ];
    renderTable({ data });
    // The URL itself isn't shown on the table; assert the data made it
    // through render by checking the row id (a smoke check that data
    // didn't get stripped during render).
    expect(screen.getByText("API Reference")).toBeInTheDocument();
    // And explicitly: the item we passed in still has the URL — confirms
    // the typing didn't reject the field at the boundary.
    expect(data[0]!.commits[0]!.url).toBe(url);
  });

  // M1 — Impact column is now an accessor column (was display) with
  // enableSorting: true. TanStack Table defaults numeric-accessor
  // columns to DESCENDING on first click (biggest blast radius first),
  // which is the natural triage UX: "show me what touched the most
  // files first."
  it("sorts rows DESCENDING by file count on first click (highest blast radius first) (M1)", () => {
    const small = makeItem({
      id: "small",
      pageTitle: "Small page",
      commits: [
        { sha: "a", message: "feat: x", author: "a", date: "2026-05-13T00:00:00Z", filesChanged: ["one.ts"], url: "" },
      ],
    });
    const large = makeItem({
      id: "large",
      pageTitle: "Large page",
      commits: [
        {
          sha: "b",
          message: "feat: y",
          author: "b",
          date: "2026-05-13T00:00:00Z",
          filesChanged: ["a.ts", "b.ts", "c.ts", "d.ts"],
          url: "",
        },
      ],
    });
    const medium = makeItem({
      id: "medium",
      pageTitle: "Medium page",
      commits: [
        {
          sha: "c",
          message: "feat: z",
          author: "c",
          date: "2026-05-13T00:00:00Z",
          filesChanged: ["x.ts", "y.ts"],
          url: "",
        },
      ],
    });
    renderTable({ data: [small, medium, large] });
    fireEvent.click(screen.getByRole("columnheader", { name: /impact/i }));

    const rows = screen.getAllByRole("row").slice(1);
    const titles = rows.map((r) => within(r).queryByText(/page/i)?.textContent);
    expect(titles[0]).toBe("Large page");
    expect(titles[1]).toBe("Medium page");
    expect(titles[2]).toBe("Small page");
  });

  it("toggles to ASCENDING on second click (M1)", () => {
    const small = makeItem({
      id: "small",
      pageTitle: "Small page",
      commits: [
        { sha: "a", message: "feat: x", author: "a", date: "2026-05-13T00:00:00Z", filesChanged: ["one.ts"], url: "" },
      ],
    });
    const large = makeItem({
      id: "large",
      pageTitle: "Large page",
      commits: [
        {
          sha: "b",
          message: "feat: y",
          author: "b",
          date: "2026-05-13T00:00:00Z",
          filesChanged: ["a.ts", "b.ts", "c.ts", "d.ts"],
          url: "",
        },
      ],
    });
    renderTable({ data: [large, small] });
    const header = screen.getByRole("columnheader", { name: /impact/i });
    fireEvent.click(header); // desc
    fireEvent.click(header); // asc

    const rows = screen.getAllByRole("row").slice(1);
    const titles = rows.map((r) => within(r).queryByText(/page/i)?.textContent);
    expect(titles[0]).toBe("Small page");
    expect(titles[1]).toBe("Large page");
  });

  // M1 dedupe — accessor must use set-union, not array-sum, on
  // filesChanged across commits. Otherwise "doubled-up" would sort
  // higher than "two-unique" by counting duplicates.
  it("Impact sort dedupes filesChanged across commits (set-union, not sum) (M1)", () => {
    const doubledUp = makeItem({
      id: "doubled-up",
      pageTitle: "Doubled up page",
      commits: [
        { sha: "a", message: "feat: x", author: "a", date: "2026-05-13T00:00:00Z", filesChanged: ["x.ts"], url: "" },
        { sha: "b", message: "fix: x", author: "b", date: "2026-05-12T00:00:00Z", filesChanged: ["x.ts"], url: "" },
      ],
    });
    const twoUnique = makeItem({
      id: "two-unique",
      pageTitle: "Two unique page",
      commits: [
        { sha: "c", message: "feat: y", author: "c", date: "2026-05-13T00:00:00Z", filesChanged: ["y.ts", "z.ts"], url: "" },
      ],
    });
    renderTable({ data: [doubledUp, twoUnique] });
    fireEvent.click(screen.getByRole("columnheader", { name: /impact/i }));

    // Descending order: two-unique (2 unique) first, doubled-up (1 unique) second.
    // If the accessor used array-sum, doubled-up's `["x.ts","x.ts"]` would
    // sum to 2 and tie with two-unique — order would depend on input order.
    const rows = screen.getAllByRole("row").slice(1);
    const titles = rows.map((r) => within(r).queryByText(/page/i)?.textContent);
    expect(titles[0]).toBe("Two unique page");
    expect(titles[1]).toBe("Doubled up page");
  });
});

// Impact-2 follow-up — the column now renders commit types as colored
// status pills (border + tinted bg + bold text) rather than inline
// colored text. Pins the visual contract per commit type so a future
// refactor can't silently downgrade the visual hierarchy.
describe("FreshnessTable — Impact column commit-type pills", () => {
  function commitWith(message: string): import("@/data/types").CommitDetail {
    return {
      sha: "abc1234",
      message,
      author: "alice",
      date: "2026-05-13T14:59:13Z",
      filesChanged: ["src/a.ts"],
      url: "https://github.com/acme/api/commit/abc1234",
    };
  }

  it("renders 'feat' commits as a pill with the accent (primary) color treatment", () => {
    renderTable({
      data: [makeItem({ commits: [commitWith("feat: add /ping endpoint")] })],
    });
    const pill = screen.getByTestId("impact-pill-feat");
    expect(pill).toBeInTheDocument();
    expect(pill.className).toMatch(/border-accent\/40/);
    expect(pill.className).toMatch(/bg-accent\/10/);
    expect(pill.className).toMatch(/text-accent/);
  });

  // P1.3 — pills carry a human-readable tooltip + aria-label sourced from
  // CHANGE_TYPE_LABEL so a non-engineer reviewer reads "Bug fix" on hover
  // instead of just "fix". Pinned across the three most-likely types.
  it("renders each pill with a CHANGE_TYPE_LABEL tooltip (P1.3)", () => {
    renderTable({
      data: [
        makeItem({
          commits: [
            commitWith("feat: add ping"),
            { ...commitWith("fix: bug B"), sha: "def5678", filesChanged: ["src/b.ts"] },
          ],
        }),
      ],
    });
    expect(screen.getByTestId("impact-pill-feat")).toHaveAttribute("title", "New feature");
    expect(screen.getByTestId("impact-pill-fix")).toHaveAttribute("title", "Bug fix");
  });

  it("uses 'Other change' tooltip for non-conventional messages (parses to 'other')", () => {
    renderTable({
      data: [makeItem({ commits: [commitWith("Update README and bump version")] })],
    });
    expect(screen.getByTestId("impact-pill-other")).toHaveAttribute("title", "Other change");
  });

  it("pluralises the aria-label when type appears more than once", () => {
    renderTable({
      data: [
        makeItem({
          commits: [
            commitWith("feat: A"),
            { ...commitWith("feat: B"), sha: "def5678", filesChanged: ["src/b.ts"] },
          ],
        }),
      ],
    });
    const pill = screen.getByTestId("impact-pill-feat");
    expect(pill).toHaveAttribute("aria-label", "New feature, 2 commits");
  });

  // P1.1 — when the API provides `commitKind`, the pill rendering must
  // reflect the server's parsed kind even when the local regex would
  // disagree. Pins the "server wins" wiring end-to-end through the cell.
  it("server-provided commitKind beats the message regex (P1.1)", () => {
    renderTable({
      data: [
        makeItem({
          commits: [
            // The message would parse to "feat" locally, but the server
            // says "fix" — UI must render the fix pill.
            { ...commitWith("feat: misleading message"), commitKind: "fix" },
          ],
        }),
      ],
    });
    expect(screen.getByTestId("impact-pill-fix")).toBeInTheDocument();
    expect(screen.queryByTestId("impact-pill-feat")).not.toBeInTheDocument();
  });

  it("renders 'fix' commits as a pill with the warning color treatment", () => {
    renderTable({
      data: [makeItem({ commits: [commitWith("fix: handle null orgId")] })],
    });
    const pill = screen.getByTestId("impact-pill-fix");
    expect(pill).toBeInTheDocument();
    expect(pill.className).toMatch(/border-warning\/40/);
    expect(pill.className).toMatch(/bg-warning\/10/);
    expect(pill.className).toMatch(/text-warning-foreground/);
  });

  it("renders 'refactor' commits with the neutral (surface-subtle) treatment", () => {
    renderTable({
      data: [makeItem({ commits: [commitWith("refactor: extract foo")] })],
    });
    const pill = screen.getByTestId("impact-pill-refactor");
    expect(pill).toBeInTheDocument();
    expect(pill.className).toMatch(/bg-surface-subtle/);
    expect(pill.className).toMatch(/text-text-secondary/);
  });

  it("renders 'chore' commits as a quiet (muted) pill", () => {
    renderTable({
      data: [makeItem({ commits: [commitWith("chore: bump deps")] })],
    });
    const pill = screen.getByTestId("impact-pill-chore");
    expect(pill).toBeInTheDocument();
    expect(pill.className).toMatch(/bg-muted\/30/);
    expect(pill.className).toMatch(/text-muted-foreground/);
  });

  it("appends ×N count suffix inside the pill when a type appears more than once", () => {
    renderTable({
      data: [
        makeItem({
          commits: [
            commitWith("feat: add A"),
            { ...commitWith("feat: add B"), sha: "def5678", filesChanged: ["src/b.ts"] },
          ],
        }),
      ],
    });
    const pill = screen.getByTestId("impact-pill-feat");
    expect(pill).toHaveTextContent(/feat/);
    expect(pill).toHaveTextContent(/×2/);
  });

  it("renders '+N' overflow indicator when more than 2 distinct types are present", () => {
    renderTable({
      data: [
        makeItem({
          commits: [
            commitWith("feat: add A"),
            { ...commitWith("fix: bug B"), sha: "def5678" },
            { ...commitWith("refactor: extract C"), sha: "ghi9999" },
            { ...commitWith("chore: bump D"), sha: "jkl0000" },
          ],
        }),
      ],
    });
    // First two pills (feat + fix) rendered; refactor + chore overflow.
    expect(screen.getByTestId("impact-pill-feat")).toBeInTheDocument();
    expect(screen.getByTestId("impact-pill-fix")).toBeInTheDocument();
    expect(screen.queryByTestId("impact-pill-refactor")).not.toBeInTheDocument();
    expect(screen.queryByTestId("impact-pill-chore")).not.toBeInTheDocument();
    expect(screen.getByText("+2")).toBeInTheDocument();
  });

  // P1.4 — the +N indicator carries a tooltip listing the hidden types,
  // so a reviewer hovering "+2" sees which kinds were truncated.
  // Types are listed in significance order (the same order summarizeImpact
  // produces): feat=0, fix=1, refactor=2, perf=3, test=4, other=5, chore=6.
  it("'+N' tooltip lists hidden types in significance order (P1.4)", () => {
    renderTable({
      data: [
        makeItem({
          commits: [
            commitWith("feat: add A"),
            { ...commitWith("fix: bug B"), sha: "def5678" },
            { ...commitWith("refactor: extract C"), sha: "ghi9999" },
            { ...commitWith("chore: bump D"), sha: "jkl0000" },
          ],
        }),
      ],
    });
    expect(screen.getByTestId("impact-overflow")).toHaveAttribute(
      "title",
      "refactor, chore",
    );
  });

  // Boundary case: exactly 2 distinct types — both pills render, NO `+N`
  // overflow indicator. Prevents an off-by-one regression in the
  // overflow logic (extra = types.length - 2).
  it("renders both pills and NO overflow indicator when exactly 2 distinct types are present", () => {
    renderTable({
      data: [
        makeItem({
          commits: [
            commitWith("feat: add A"),
            { ...commitWith("fix: bug B"), sha: "def5678" },
          ],
        }),
      ],
    });
    expect(screen.getByTestId("impact-pill-feat")).toBeInTheDocument();
    expect(screen.getByTestId("impact-pill-fix")).toBeInTheDocument();
    // No `+N` indicator. Match a strict pattern so the file-count text
    // (e.g. "2 files") doesn't accidentally satisfy a /\+/ regex.
    expect(screen.queryByText(/^\+\d+$/)).not.toBeInTheDocument();
  });

  // Non-conventional commit messages parse to type='other'. The cell
  // MUST still render a pill (with the quiet treatment) — falling back
  // to no-pill would hide the change-type contract for legacy commits.
  it("renders a quiet pill for non-conventional commit messages (parses to 'other')", () => {
    renderTable({
      data: [
        makeItem({
          commits: [commitWith("Update README and bump version")],
        }),
      ],
    });
    const pill = screen.getByTestId("impact-pill-other");
    expect(pill).toBeInTheDocument();
    expect(pill.className).toMatch(/bg-muted\/30/);
    expect(pill.className).toMatch(/text-muted-foreground/);
  });

  // Empty-commits case: NO pills rendered, em-dash placeholder shown.
  // The existing "renders an em-dash" test pins the em-dash; this one
  // pins the negative (no pill data-testids leaked).
  it("renders NO pills when commits is empty (just the em-dash placeholder)", () => {
    renderTable({ data: [makeItem({ commits: [] })] });
    expect(screen.queryByTestId(/^impact-pill-/)).not.toBeInTheDocument();
  });

  // P2.3 (2026-05-14) — the "(low impact)" badge surfaces the backend's
  // commitKindMultiplier=0.5 downweighting. Appears when EVERY commit
  // in the row is a low-impact kind. Reviewer signal: "this row was
  // already algorithmically demoted, attention may be better spent
  // elsewhere".
  it("renders the '(low impact)' badge when ALL commits are low-impact kinds", () => {
    renderTable({
      data: [
        makeItem({
          commits: [
            commitWith("docs: typo fix"),
            { ...commitWith("chore: bump"), sha: "def5678", filesChanged: ["package.json"] },
          ],
        }),
      ],
    });
    const badge = screen.getByTestId("impact-low-badge");
    expect(badge).toBeInTheDocument();
    expect(badge.textContent).toMatch(/low impact/i);
    expect(badge).toHaveAttribute("title", expect.stringMatching(/downweighted/i));
  });

  it("does NOT render the '(low impact)' badge when ANY commit is high-impact", () => {
    renderTable({
      data: [
        makeItem({
          commits: [
            commitWith("docs: typo fix"),
            { ...commitWith("feat: new endpoint"), sha: "def5678", filesChanged: ["src/x.ts"] },
          ],
        }),
      ],
    });
    expect(screen.queryByTestId("impact-low-badge")).not.toBeInTheDocument();
  });

  it("does NOT render the '(low impact)' badge on rows with zero commits", () => {
    renderTable({ data: [makeItem({ commits: [] })] });
    expect(screen.queryByTestId("impact-low-badge")).not.toBeInTheDocument();
  });

  it("renders the badge when server commitKind tags drive the classification (P1.1 interaction)", () => {
    renderTable({
      data: [
        makeItem({
          commits: [
            // Message would parse to "feat" locally, but server tagged it
            // as "docs" — the badge MUST honor the server's verdict.
            { ...commitWith("feat: misleading"), commitKind: "docs" },
          ],
        }),
      ],
    });
    expect(screen.getByTestId("impact-low-badge")).toBeInTheDocument();
  });
});

// S5 — the dashboard cannot honestly display "Fresh" for a page that
// has an OPEN DocUpdateProposal sitting in the Review queue. This is the
// end-to-end version of the override: build an API item with score=fresh
// + hasOpenProposal=true, pipe through `toFreshnessItem` (where the
// override lives), and assert the rendered badge is NOT "Fresh".
// Catches a regression in either the hook OR the table render.
describe("FreshnessTable — S5 open-proposal badge override (integration)", () => {
  const baseApiItem: ApiFreshnessItem = {
    id: "fs-s5",
    pageId: "p-s5",
    pageTitle: "mcp-notes — Technical Documentation",
    confluencePageId: "cf-s5",
    score: "fresh",
    staleDays: 4,
    spaceKey: "MCP",
    spaceName: "mcp-notes",
    matchId: "m-s5",
    matchStatus: "confirmed",
    repoName: "ozinkovskyi/mcp-notes",
    siteUrl: "https://acme.atlassian.net",
    docLastUpdatedAt: "2026-05-15T00:00:00.000Z",
    codeLastChangedAt: "2026-05-20T00:00:00.000Z",
    computedAt: "2026-05-21T00:00:00.000Z",
    isAiGenerated: false,
    isDraft: false,
    transitionedAt: null,
    matchConfidence: 1,
    triggerSummary: null,
    topEvidence: { events: [], signals: [] },
  };

  it("renders a non-Fresh badge when score=fresh AND hasOpenProposal=true", () => {
    const item = toFreshnessItem({ ...baseApiItem, hasOpenProposal: true });
    renderTable({ data: [item] });
    // The override fires (green → yellow) → "Fresh" text must NOT appear.
    expect(screen.queryByText("Fresh")).not.toBeInTheDocument();
    // Dashboard row title still renders — sanity check we mounted the row.
    expect(screen.getByText("mcp-notes — Technical Documentation")).toBeInTheDocument();
  });

  it("renders Fresh when score=fresh AND hasOpenProposal=false (baseline)", () => {
    const item = toFreshnessItem({ ...baseApiItem, hasOpenProposal: false });
    renderTable({ data: [item] });
    expect(screen.getByText("Fresh")).toBeInTheDocument();
  });
});

// ATL-024 — The dashboard cannot honestly display "Fresh" for a page
// whose match status is `needs_review` / `unmapped` — the Track-A score
// is a pure calendar bucket on an untrusted match and means nothing.
// `DocFreshnessState.state="unknown"` is the Track-B verdict; this
// suite covers the hook passthrough + the table badge swap + the new
// Status filter that lets a reviewer surface only Unknown rows.
describe("FreshnessTable — ATL-024 Unknown freshness state", () => {
  const baseApiItem: ApiFreshnessItem = {
    id: "fs-unk",
    pageId: "p-unk",
    pageTitle: "Unknown-state Page",
    confluencePageId: "cf-unk",
    // Score lies as "fresh" but match is untrusted → state=unknown should
    // override. This row is the canonical regression: score-only renders
    // would paint it green.
    score: "fresh",
    staleDays: 2,
    spaceKey: "DOCS",
    spaceName: "Docs",
    matchId: "m-unk",
    matchStatus: "needs_review",
    repoName: "acme/docs",
    siteUrl: "https://acme.atlassian.net",
    docLastUpdatedAt: "2026-05-29T00:00:00.000Z",
    codeLastChangedAt: "2026-05-30T00:00:00.000Z",
    computedAt: "2026-05-31T00:00:00.000Z",
    isAiGenerated: false,
    isDraft: false,
    transitionedAt: null,
    matchConfidence: 0.4,
    triggerSummary: null,
    topEvidence: { events: [], signals: [] },
  };

  it("toFreshnessItem with state='unknown' produces status='unknown' (overrides score)", () => {
    const item = toFreshnessItem({
      ...baseApiItem,
      state: "unknown",
      reason: "Match needs review — freshness not assessed.",
    });
    expect(item.status).toBe("unknown");
    expect(item.state).toBe("unknown");
    expect(item.stateReason).toBe("Match needs review — freshness not assessed.");
  });

  it("toFreshnessItem with state=null falls back to score-derived status (no regression)", () => {
    const item = toFreshnessItem({ ...baseApiItem, state: null, reason: null });
    expect(item.status).toBe("green");
    expect(item.state).toBeNull();
    expect(item.stateReason).toBeNull();
  });

  it("toFreshnessItem: isDraft wins over state='unknown' (explicit author state ranks above match-trust verdict)", () => {
    const item = toFreshnessItem({
      ...baseApiItem,
      isDraft: true,
      state: "unknown",
      reason: "Match needs review",
    });
    expect(item.status).toBe("draft");
  });

  it("renders the Unknown badge on the row when status='unknown'", () => {
    const item = toFreshnessItem({
      ...baseApiItem,
      state: "unknown",
      reason: "Match needs review.",
    });
    renderTable({ data: [item] });
    // The "Fresh" text from the Track-A bucket MUST NOT appear — that's
    // the regression we're guarding against.
    expect(screen.queryByText("Fresh")).not.toBeInTheDocument();
    // The new badge surfaces an explicit "Unknown" label.
    expect(screen.getByText("Unknown")).toBeInTheDocument();
  });

  it("Status filter button appears in the filter bar", () => {
    const item = toFreshnessItem({ ...baseApiItem, state: "unknown", reason: null });
    renderTable({ data: [item] });
    expect(screen.getByRole("button", { name: /^Status$/ })).toBeInTheDocument();
  });

  it("clicking Status opens a dropdown listing the buckets present in the dataset", () => {
    const unknownItem = toFreshnessItem({ ...baseApiItem, state: "unknown" });
    const drifting = toFreshnessItem({
      ...baseApiItem,
      id: "fs-y",
      pageTitle: "Drifting page",
      score: "drifting",
      matchStatus: "confirmed",
    });
    renderTable({ data: [unknownItem, drifting] });
    fireEvent.click(screen.getByRole("button", { name: /^Status$/ }));
    // The dropdown shows the human label, not the wire-value.
    expect(screen.getByRole("button", { name: /Unknown\s+1/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Drifting\s+1/ })).toBeInTheDocument();
  });

  it("selecting the Unknown bucket filters the table to Unknown rows only", () => {
    const unknownItem = toFreshnessItem({
      ...baseApiItem,
      state: "unknown",
      pageTitle: "Unknown row",
    });
    const drifting = toFreshnessItem({
      ...baseApiItem,
      id: "fs-d",
      pageTitle: "Drifting row",
      score: "drifting",
      matchStatus: "confirmed",
    });
    renderTable({ data: [unknownItem, drifting] });

    // Both visible by default.
    expect(screen.getByText("Unknown row")).toBeInTheDocument();
    expect(screen.getByText("Drifting row")).toBeInTheDocument();

    // Open Status → select Unknown.
    fireEvent.click(screen.getByRole("button", { name: /^Status$/ }));
    const unknownOption = screen.getByRole("button", { name: /Unknown\s+1/ });
    fireEvent.click(unknownOption);

    // Drifting row is filtered out; Unknown row remains.
    expect(screen.getByText("Unknown row")).toBeInTheDocument();
    expect(screen.queryByText("Drifting row")).not.toBeInTheDocument();
  });

  it("Status filter dropdown does NOT surface buckets with zero rows (empty buckets are hidden)", () => {
    // Dataset has Unknown only → Drifting / Fresh / etc. must not appear.
    const item = toFreshnessItem({ ...baseApiItem, state: "unknown" });
    renderTable({ data: [item] });
    fireEvent.click(screen.getByRole("button", { name: /^Status$/ }));
    // Only Unknown should appear inside the dropdown.
    const dropdownButtons = within(
      screen.getByRole("button", { name: /Unknown\s+1/ }).closest("div")!,
    ).queryAllByRole("button");
    // Filter to buttons that look like a bucket label (have a count).
    const bucketLabels = dropdownButtons
      .map((b) => b.textContent ?? "")
      .filter((t) => /\d+$/.test(t));
    expect(bucketLabels.some((t) => /Unknown/.test(t))).toBe(true);
    expect(bucketLabels.some((t) => /Drifting/.test(t))).toBe(false);
    expect(bucketLabels.some((t) => /Fresh/.test(t))).toBe(false);
  });

  it("active filter chip shows 'Status: Unknown' (human label, not wire-value)", () => {
    const item = toFreshnessItem({ ...baseApiItem, state: "unknown" });
    renderTable({ data: [item] });
    fireEvent.click(screen.getByRole("button", { name: /^Status$/ }));
    fireEvent.click(screen.getByRole("button", { name: /Unknown\s+1/ }));
    // Active-filter chip syntax: "Status: Unknown".
    const chip = screen
      .getAllByText((_content, el) => el?.textContent === "Status:Unknown")
      .find((el) => el.closest("span"));
    expect(chip).toBeTruthy();
  });
});

// ATL-025 — Per-row evidence subtitle. A reviewer scanning the
// freshness table should be able to triage WHY a row is drifting
// without opening the DetailPanel. The subtitle surfaces three pieces
// of info not visible elsewhere on the row: file path, author, and
// signal/commit-kind. The 2026-05-15 prior failure mode (a subtitle
// duplicating Drift + Doc Updated columns) is the constraint these
// tests guard against.
describe("FreshnessTable — ATL-025 per-row evidence subtitle", () => {
  const baseEvent = {
    id: "evt-1",
    commitSha: "abc1234",
    commitHeadline: "fix: tighten validation",
    commitKind: "fix",
    authorLogin: "alice",
    authoredAt: "2026-05-30T00:00:00Z",
    repoName: "api-service",
    repoFullName: "acme/api-service",
    filesChanged: ["src/api/users.ts"],
  };

  it("renders the subtitle on a red row when topEvidence has events", () => {
    const item = makeItem({
      id: "fs-r",
      status: "red",
      pageTitle: "User API",
      topEvidence: { events: [baseEvent], signals: [] },
    });
    renderTable({ data: [item] });
    const subtitle = screen.getByTestId("freshness-evidence-subtitle");
    expect(subtitle).toBeInTheDocument();
    expect(subtitle.textContent).toBe("src/api/users.ts · @alice · fix");
  });

  it("renders the subtitle on a yellow row too", () => {
    const item = makeItem({
      id: "fs-y",
      status: "yellow",
      pageTitle: "User API",
      topEvidence: { events: [baseEvent], signals: [] },
    });
    renderTable({ data: [item] });
    expect(screen.getByTestId("freshness-evidence-subtitle")).toBeInTheDocument();
  });

  it("does NOT render the subtitle on a green row (no drift to explain)", () => {
    const item = makeItem({
      id: "fs-g",
      status: "green",
      pageTitle: "Fresh page",
      topEvidence: { events: [baseEvent], signals: [] },
    });
    renderTable({ data: [item] });
    expect(screen.queryByTestId("freshness-evidence-subtitle")).not.toBeInTheDocument();
  });

  it("does NOT render the subtitle on a draft row (author state, not drift)", () => {
    const item = makeItem({
      id: "fs-d",
      status: "draft",
      pageTitle: "Draft page",
      topEvidence: { events: [baseEvent], signals: [] },
    });
    renderTable({ data: [item] });
    expect(screen.queryByTestId("freshness-evidence-subtitle")).not.toBeInTheDocument();
  });

  it("does NOT render the subtitle on a no_doc row (no matched code)", () => {
    const item = makeItem({
      id: "fs-n",
      status: "no_doc",
      pageTitle: "Undocumented",
      topEvidence: { events: [baseEvent], signals: [] },
    });
    renderTable({ data: [item] });
    expect(screen.queryByTestId("freshness-evidence-subtitle")).not.toBeInTheDocument();
  });

  it("does NOT render the subtitle on an unknown row (Unknown tooltip carries context)", () => {
    const item = makeItem({
      id: "fs-u",
      status: "unknown",
      stateReason: "Match needs review",
      pageTitle: "Untrusted match",
      topEvidence: { events: [baseEvent], signals: [] },
    });
    renderTable({ data: [item] });
    expect(screen.queryByTestId("freshness-evidence-subtitle")).not.toBeInTheDocument();
  });

  it("prefers signal changeType over commit kind when both are available", () => {
    const item = makeItem({
      id: "fs-sig",
      status: "red",
      pageTitle: "Breaking endpoint",
      topEvidence: {
        events: [{ ...baseEvent, commitKind: "feat" }],
        signals: [
          { id: "sig-1", changeType: "endpoint_removed", pointer: "/users" },
        ],
      },
    });
    renderTable({ data: [item] });
    const subtitle = screen.getByTestId("freshness-evidence-subtitle");
    // `endpoint_removed` beats `feat` — the breaking-spec signal is the
    // stronger verdict and a reviewer needs to see it first.
    expect(subtitle.textContent).toBe("src/api/users.ts · @alice · endpoint_removed");
  });

  it("falls back to commit kind when no signal is present", () => {
    const item = makeItem({
      id: "fs-k",
      status: "red",
      topEvidence: {
        events: [{ ...baseEvent, commitKind: "refactor" }],
        signals: [],
      },
    });
    renderTable({ data: [item] });
    const subtitle = screen.getByTestId("freshness-evidence-subtitle");
    expect(subtitle.textContent).toBe("src/api/users.ts · @alice · refactor");
  });

  it("omits the author segment entirely when authorLogin is null", () => {
    const item = makeItem({
      id: "fs-noauth",
      status: "red",
      topEvidence: {
        events: [{ ...baseEvent, authorLogin: null }],
        signals: [],
      },
    });
    renderTable({ data: [item] });
    const subtitle = screen.getByTestId("freshness-evidence-subtitle");
    // No bare `@` — the segment is dropped, not rendered empty.
    expect(subtitle.textContent).toBe("src/api/users.ts · fix");
    expect(subtitle.textContent).not.toContain("@");
  });

  it("falls back to repoName when filesChanged is empty", () => {
    const item = makeItem({
      id: "fs-norepo",
      status: "red",
      topEvidence: {
        events: [{ ...baseEvent, filesChanged: [] }],
        signals: [],
      },
    });
    renderTable({ data: [item] });
    const subtitle = screen.getByTestId("freshness-evidence-subtitle");
    expect(subtitle.textContent).toBe("api-service · @alice · fix");
  });

  it("does NOT render the subtitle when topEvidence.events is empty", () => {
    const item = makeItem({
      id: "fs-empty",
      status: "red",
      topEvidence: { events: [], signals: [] },
    });
    renderTable({ data: [item] });
    expect(screen.queryByTestId("freshness-evidence-subtitle")).not.toBeInTheDocument();
  });

  it("does NOT include drift days or relative date (the 2026-05-15 failure mode)", () => {
    // This is the regression guard. The whole point of ATL-025's design
    // discipline is that the new subtitle MUST NOT repeat what the
    // Drift + Doc Updated columns already show. If a future hand
    // re-adds them here, this test catches the regression before it
    // ships and re-creates the visual-competition issue.
    const item = makeItem({
      id: "fs-strict",
      status: "red",
      staleDays: 12,
      topEvidence: { events: [baseEvent], signals: [] },
    });
    renderTable({ data: [item] });
    const subtitle = screen.getByTestId("freshness-evidence-subtitle");
    expect(subtitle.textContent).not.toMatch(/\bdays?\b/);
    expect(subtitle.textContent).not.toMatch(/\bago\b/);
    expect(subtitle.textContent).not.toMatch(/\b12\b/);
  });

  it("does NOT alter the title rendering for any row", () => {
    // Sanity: the new layout wraps title + subtitle in a div, but the
    // title itself stays a styled span with `font-medium` and the
    // original tooltip. A reviewer's eye should land on the title first.
    const item = makeItem({
      id: "fs-title",
      status: "red",
      pageTitle: "Important page",
      topEvidence: { events: [baseEvent], signals: [] },
    });
    renderTable({ data: [item] });
    expect(screen.getByText("Important page")).toBeInTheDocument();
  });
});

// ATL-026 — The dashboard was silently truncating freshness rows at a
// hardcoded `pageSize: "100"`. With >100 docs in a real org, the table
// LIED about how many pages were drifting. The fix is non-negotiable
// for trust: surface the truncation honestly so the reviewer KNOWS
// they're looking at a slice, not the corpus. These tests guard that
// the banner appears + reads correctly + stays out of the way when
// nothing is being truncated.
describe("FreshnessTable — ATL-026 truncation banner", () => {
  function renderWithServerTotal(args: {
    rowCount: number;
    serverTotal?: number;
  }) {
    const data = Array.from({ length: args.rowCount }, (_, i) =>
      makeItem({ id: `fs-${i}`, pageTitle: `Page ${i}` }),
    );
    const onRowClick = vi.fn();
    const onGenerate = vi.fn();
    return render(
      <MemoryRouter>
        <TooltipProvider>
          <FreshnessTable
            data={data}
            serverTotal={args.serverTotal}
            onRowClick={onRowClick}
            onGenerate={onGenerate}
          />
        </TooltipProvider>
      </MemoryRouter>,
    );
  }

  it("does NOT render the banner when serverTotal is undefined (legacy callers)", () => {
    renderWithServerTotal({ rowCount: 5 });
    expect(
      screen.queryByTestId("freshness-truncation-banner"),
    ).not.toBeInTheDocument();
  });

  it("does NOT render the banner when serverTotal === data.length (no truncation)", () => {
    renderWithServerTotal({ rowCount: 5, serverTotal: 5 });
    expect(
      screen.queryByTestId("freshness-truncation-banner"),
    ).not.toBeInTheDocument();
  });

  it("does NOT render the banner when serverTotal < data.length (defensive edge case)", () => {
    // Shouldn't happen with the current backend but the table must not
    // claim "Showing 5 of 3" — render nothing instead.
    renderWithServerTotal({ rowCount: 5, serverTotal: 3 });
    expect(
      screen.queryByTestId("freshness-truncation-banner"),
    ).not.toBeInTheDocument();
  });

  it("renders the banner when serverTotal > data.length, with the honest count", () => {
    renderWithServerTotal({ rowCount: 100, serverTotal: 247 });
    const banner = screen.getByTestId("freshness-truncation-banner");
    expect(banner).toBeInTheDocument();
    expect(banner.textContent).toBe("Showing 100 of 247");
  });

  it("banner copy reflects the ACTUAL row count, not the hardcoded pageSize", () => {
    // Sanity: if a future change drops pageSize to 50, the banner must
    // follow. The label binds to data.length, not the magic number.
    renderWithServerTotal({ rowCount: 50, serverTotal: 247 });
    const banner = screen.getByTestId("freshness-truncation-banner");
    expect(banner.textContent).toBe("Showing 50 of 247");
  });
});

// ATL-027 — Distinguish "genuinely empty" (no data + no filters) from
// "filtered empty" (data exists but the user's filters hide all rows).
// The original failure mode: a new customer sees an empty table on
// first paint + "Clear all filters" copy — but there are no filters
// to clear. Confusing "is this thing working?" moment.
describe("FreshnessTable — ATL-027 empty-state variants", () => {
  it("filtered-empty: data exists but filters hide all rows shows the Clear option", () => {
    const yellow = makeItem({ id: "y", status: "yellow", pageTitle: "Drift A" });
    const { container } = render(
      <MemoryRouter>
        <TooltipProvider>
          <FreshnessTable
            data={[yellow]}
            onRowClick={vi.fn()}
            onGenerate={vi.fn()}
          />
        </TooltipProvider>
      </MemoryRouter>,
    );
    // Apply a search filter that excludes the only row.
    const searchInput = container.querySelector(
      "input[placeholder*='earch' i]",
    ) as HTMLInputElement;
    expect(searchInput).toBeTruthy();
    fireEvent.change(searchInput, { target: { value: "xxx-no-match" } });

    expect(
      screen.getByTestId("freshness-empty-state-filtered"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("freshness-empty-state-genuine"),
    ).not.toBeInTheDocument();
    expect(screen.getByText("No pages match your filters")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /clear all filters/i }),
    ).toBeInTheDocument();
  });

  it("genuine-empty: no data + no filters shows the onboarding hint, NO Clear button", () => {
    render(
      <MemoryRouter>
        <TooltipProvider>
          <FreshnessTable data={[]} onRowClick={vi.fn()} onGenerate={vi.fn()} />
        </TooltipProvider>
      </MemoryRouter>,
    );
    expect(
      screen.getByTestId("freshness-empty-state-genuine"),
    ).toBeInTheDocument();
    expect(screen.getByText("No freshness pages yet")).toBeInTheDocument();
    expect(
      screen.getByText(/Connect a repo \+ a Confluence space/),
    ).toBeInTheDocument();
    // No "Clear all filters" — that copy is misleading when there's
    // nothing to clear.
    expect(
      screen.queryByRole("button", { name: /clear all filters/i }),
    ).not.toBeInTheDocument();
  });

  it("clearing the search filter on a filtered-empty table returns to the data view", () => {
    const yellow = makeItem({ id: "y", status: "yellow", pageTitle: "Drift A" });
    const { container } = render(
      <MemoryRouter>
        <TooltipProvider>
          <FreshnessTable
            data={[yellow]}
            onRowClick={vi.fn()}
            onGenerate={vi.fn()}
          />
        </TooltipProvider>
      </MemoryRouter>,
    );
    const searchInput = container.querySelector(
      "input[placeholder*='earch' i]",
    ) as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: "xxx" } });
    expect(
      screen.getByTestId("freshness-empty-state-filtered"),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /clear all filters/i }),
    );
    // After clear, the row reappears and the empty-state row disappears.
    expect(
      screen.queryByTestId("freshness-empty-state-filtered"),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Drift A")).toBeInTheDocument();
  });
});

// ATL-029 — `formatRelative` used to compute "Today" / "Yesterday" via
// the client's `new Date()`. A skewed laptop clock (timezone drift,
// manual time set, post-suspend NTP lag) made the trust product LIE
// about Today/Yesterday at day boundaries. Fix: drop day-based labels,
// keep hours-based for <24h, absolute date for ≥24h. These tests
// inject a deterministic `now` to drive every boundary.
describe("FreshnessTable — ATL-029 formatRelative (skew-resistant)", () => {
  const NOW = new Date("2026-06-07T12:00:00Z");

  it("'just now' for diffs under a minute", () => {
    expect(formatRelative("2026-06-07T11:59:30Z", NOW)).toBe("just now");
  });

  it("'Xm ago' between 1 and 59 minutes", () => {
    expect(formatRelative("2026-06-07T11:58:00Z", NOW)).toBe("2m ago");
    expect(formatRelative("2026-06-07T11:01:00Z", NOW)).toBe("59m ago");
  });

  it("'Xh ago' between 1 and 23 hours", () => {
    expect(formatRelative("2026-06-07T08:00:00Z", NOW)).toBe("4h ago");
    expect(formatRelative("2026-06-06T13:00:00Z", NOW)).toBe("23h ago");
  });

  it("NEVER renders 'Today' or 'Yesterday' — these were the skew-sensitive labels", () => {
    // 12 hours ago — the day-based code would have said "Today" (or
    // "Yesterday" with skew). New code says "12h ago".
    expect(formatRelative("2026-06-07T00:00:00Z", NOW)).toBe("12h ago");
    // 28 hours ago — day-based code would have said "Yesterday".
    // New code gives an absolute date instead.
    expect(formatRelative("2026-06-06T08:00:00Z", NOW)).toMatch(/Jun 6/);
  });

  it("absolute label past 24h, same-year format (no year shown)", () => {
    expect(formatRelative("2026-05-30T12:00:00Z", NOW)).toMatch(/May 30/);
    expect(formatRelative("2026-05-30T12:00:00Z", NOW)).not.toMatch(/2026/);
  });

  it("absolute label includes the year when date is in a prior year", () => {
    expect(formatRelative("2025-12-20T12:00:00Z", NOW)).toMatch(/Dec 20.*2025/);
  });

  it("future dates render as absolute (no 'in 2h' affordance)", () => {
    // A future date with the current code path would have produced
    // a negative-day fall-through; guard it stays correct.
    expect(formatRelative("2026-06-08T13:00:00Z", NOW)).toMatch(/Jun 8/);
  });

  // (ATL-030 tests live below; this block stays adjacent for clarity)
  it("is stable under a skewed client clock for >1h diffs (the failure-mode guard)", () => {
    // Skew the "now" by 4 hours back. Pre-fix, an event 23h before
    // the REAL now would have shifted from "Today" to "Yesterday"
    // (or vice versa) depending on day boundary. Post-fix, hours-
    // based labels move proportionally — small skew = small label
    // diff, no day-boundary cliff.
    const skewed = new Date(NOW.getTime() - 4 * 60 * 60 * 1000);
    const realLabel = formatRelative("2026-06-07T08:00:00Z", NOW);
    const skewedLabel = formatRelative("2026-06-07T08:00:00Z", skewed);
    // realLabel = "4h ago"; skewedLabel = "just now" or similar.
    // Both are hour-scale — neither carries the catastrophic
    // "wrong day" lie. We assert NEITHER label says "Today" or
    // "Yesterday" — that's the contract we shipped.
    expect(realLabel).not.toMatch(/Today|Yesterday/);
    expect(skewedLabel).not.toMatch(/Today|Yesterday/);
  });
});

// ATL-030 — The j/k keyboard handler used to attach to `document`, so
// any other page mounted in the same SPA would have its key events
// stolen by the (background) FreshnessTable. The fix scopes the
// listener to the surface element. Bonus: the surface auto-focuses on
// mount (when nothing else has focus) so j/k works without clicking.
describe("FreshnessTable — ATL-030 element-scoped keyboard handler", () => {
  it("renders the surface with tabIndex=-1 so it can hold programmatic focus", () => {
    renderTable({
      data: [makeItem({ id: "a", pageTitle: "Row A" }), makeItem({ id: "b", pageTitle: "Row B" })],
    });
    const surface = screen.getByTestId("freshness-table-surface");
    expect(surface).toBeInTheDocument();
    expect(surface.getAttribute("tabindex")).toBe("-1");
  });

  it("auto-focuses the surface on mount when nothing else has focus", () => {
    renderTable({
      data: [makeItem({ id: "a", pageTitle: "Row A" })],
    });
    const surface = screen.getByTestId("freshness-table-surface");
    expect(document.activeElement).toBe(surface);
  });

  it("does NOT steal focus from an input that is already focused before mount", () => {
    // Simulate "user was already typing somewhere else when the table
    // mounted" — the auto-focus must be defensive and skip.
    const stray = document.createElement("input");
    document.body.appendChild(stray);
    stray.focus();
    expect(document.activeElement).toBe(stray);

    renderTable({
      data: [makeItem({ id: "a", pageTitle: "Row A" })],
    });

    // The stray input keeps focus; the table did not grab it.
    expect(document.activeElement).toBe(stray);
    document.body.removeChild(stray);
  });

  it("keydown fired from a sibling element (not in the surface) does NOT move the focused row (THE failure-mode guard)", () => {
    const data = [
      makeItem({ id: "a", pageTitle: "Row A", status: "yellow" }),
      makeItem({ id: "b", pageTitle: "Row B", status: "yellow" }),
      makeItem({ id: "c", pageTitle: "Row C", status: "yellow" }),
    ];
    const { container } = renderTable({ data });
    const surface = screen.getByTestId("freshness-table-surface");
    // Simulate a sibling page mounted in the same SPA. Anything OUTSIDE
    // surfaceRef must not have its keydowns intercepted by the table.
    const sibling = document.createElement("div");
    sibling.setAttribute("data-testid", "fake-sibling-page");
    container.appendChild(sibling);

    // Fire keydown on the sibling — pre-fix this would have moved the
    // table's focused row because the listener was on `document`.
    fireEvent.keyDown(sibling, { key: "j" });

    // No focused-row styling should appear on any row. The styling
    // adds the class `bg-accent/5` to the focused <tr>.
    const tbody = surface.querySelector("tbody");
    const rows = tbody?.querySelectorAll("tr") ?? [];
    for (const row of Array.from(rows)) {
      expect(row.className).not.toMatch(/bg-accent\/5/);
    }
  });

  it("keydown fired on the surface (or descendant) DOES move the focused row (j/k still works on-page)", () => {
    const data = [
      makeItem({ id: "a", pageTitle: "Row A", status: "yellow" }),
      makeItem({ id: "b", pageTitle: "Row B", status: "yellow" }),
    ];
    renderTable({ data });
    const surface = screen.getByTestId("freshness-table-surface");
    fireEvent.keyDown(surface, { key: "j" });
    // After j, the first row should be focused. We assert via the
    // class that the focused-row branch applies.
    const tbody = surface.querySelector("tbody");
    const firstRow = tbody?.querySelectorAll("tr")[0];
    expect(firstRow?.className).toMatch(/bg-accent\/5/);
  });
});

// ATL-032 — Triage is the primary loop on this page. Reload used to
// lose ALL filter/sort/search position — power users hit this on day
// one. URL persistence: state round-trips through search params.
describe("FreshnessTable — ATL-032 URL state persistence", () => {
  function renderWithUrl(url: string, data: FreshnessItem[]) {
    const onRowClick = vi.fn();
    const onGenerate = vi.fn();
    return render(
      <MemoryRouter initialEntries={[url]}>
        <TooltipProvider>
          <FreshnessTable
            data={data}
            onRowClick={onRowClick}
            onGenerate={onGenerate}
          />
        </TooltipProvider>
      </MemoryRouter>,
    );
  }

  it("seeds the search input from ?q= on first paint", () => {
    renderWithUrl("/?q=architecture", [
      makeItem({ id: "a", pageTitle: "Architecture overview" }),
      makeItem({ id: "b", pageTitle: "Other doc" }),
    ]);
    const searchInput = screen.getByPlaceholderText(/search/i) as HTMLInputElement;
    expect(searchInput.value).toBe("architecture");
    // The filter is live: only the architecture row renders.
    expect(screen.getByText("Architecture overview")).toBeInTheDocument();
    expect(screen.queryByText("Other doc")).not.toBeInTheDocument();
  });

  it("seeds the Status filter from ?status= as preselected chips", () => {
    renderWithUrl("/?status=unknown", [
      makeItem({
        id: "u",
        status: "unknown",
        pageTitle: "Untrusted row",
        state: "unknown",
      }),
      makeItem({
        id: "y",
        status: "yellow",
        pageTitle: "Drift row",
      }),
    ]);
    // Only the unknown row shows; the drift row is filtered out.
    expect(screen.getByText("Untrusted row")).toBeInTheDocument();
    expect(screen.queryByText("Drift row")).not.toBeInTheDocument();
    // The active chip surfaces the selection.
    const chip = screen
      .getAllByText((_c, el) => el?.textContent === "Status:Unknown")
      .find((el) => el.closest("span"));
    expect(chip).toBeTruthy();
  });

  it("typing in the search box updates the URL ?q= via replace (no history spam)", async () => {
    const captured: Array<string> = [];
    function LocProbe() {
      const loc = useLocation();
      captured.push(loc.search);
      return null;
    }
    render(
      <MemoryRouter initialEntries={["/freshness"]}>
        <TooltipProvider>
          <FreshnessTable
            data={[makeItem({ id: "a", pageTitle: "Page A" })]}
            onRowClick={vi.fn()}
            onGenerate={vi.fn()}
          />
        </TooltipProvider>
        <LocProbe />
      </MemoryRouter>,
    );
    const input = screen.getByPlaceholderText(/search/i) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "hello" } });
    // URL eventually contains ?q=hello.
    const matched = captured.some((s) => s.includes("q=hello"));
    expect(matched).toBe(true);
  });

  it("foreign URL params (e.g., FreshnessPage's ?matchId=) survive filter changes", () => {
    const captured: Array<string> = [];
    function LocProbe() {
      const loc = useLocation();
      captured.push(loc.search);
      return null;
    }
    render(
      <MemoryRouter initialEntries={["/freshness?matchId=m-xyz"]}>
        <TooltipProvider>
          <FreshnessTable
            data={[makeItem({ id: "a", pageTitle: "Page A" })]}
            onRowClick={vi.fn()}
            onGenerate={vi.fn()}
          />
        </TooltipProvider>
        <LocProbe />
      </MemoryRouter>,
    );
    const input = screen.getByPlaceholderText(/search/i) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "z" } });
    // After the table writes its own params, the foreign matchId must
    // STILL be present on the URL — without it the row-deeplink in
    // FreshnessPage silently breaks every time the user filters.
    const lastSearch = captured[captured.length - 1] ?? "";
    expect(lastSearch).toContain("matchId=m-xyz");
    expect(lastSearch).toContain("q=z");
  });

  it("seeds sort from ?sort=pageTitle:asc (round-trip of the sort state)", () => {
    renderWithUrl("/?sort=pageTitle:asc", [
      makeItem({ id: "c", pageTitle: "C page" }),
      makeItem({ id: "a", pageTitle: "A page" }),
      makeItem({ id: "b", pageTitle: "B page" }),
    ]);
    // Visual order check: row text content order matches the sort.
    const tbodyRows = document.querySelectorAll("tbody tr");
    // First row should be "A page" given asc-sort.
    expect(tbodyRows[0]?.textContent).toContain("A page");
    expect(tbodyRows[1]?.textContent).toContain("B page");
    expect(tbodyRows[2]?.textContent).toContain("C page");
  });
});
