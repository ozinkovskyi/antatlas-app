import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";

// S5.x — caveat banner / contextualized empty state both wire through
// useApproveMatch. Stub useApi at the boundary so the component renders
// without ClerkProvider, mirroring the FreshnessTable test pattern.
const mockApiPost = vi.fn().mockResolvedValue({});
vi.mock("@/hooks/useApi", () => ({
  useApi: () => ({ get: vi.fn(), post: mockApiPost, put: vi.fn() }),
}));

import { FreshnessEvidenceList } from "@/components/dashboard/FreshnessEvidenceList";
import type {
  FreshnessEvidenceEvent,
  FreshnessEvidenceSignal,
  SpecChangeType,
} from "@/hooks/useFreshnessDetail";
import type { MatchStatus } from "@/data/types";

function makeSignal(over: Partial<FreshnessEvidenceSignal> & { changeType: SpecChangeType }): FreshnessEvidenceSignal {
  return {
    id: over.id ?? "sig-1",
    changeType: over.changeType,
    pointer: over.pointer ?? "GET /widgets",
    eventId: over.eventId ?? "evt-1",
    before: over.before ?? null,
    after: over.after ?? null,
    commitSha: over.commitSha ?? "abc1234567890",
    authoredAt: over.authoredAt ?? new Date().toISOString(),
    // `in` check so an explicit null overrides the default "alice" —
    // ?? would coerce null back to the fallback, breaking author-null tests.
    authorLogin: "authorLogin" in over ? (over.authorLogin ?? null) : "alice",
    authorName: "authorName" in over ? (over.authorName ?? null) : null,
    prNumber: over.prNumber ?? null,
    repoFullName: over.repoFullName ?? "acme/widgets",
  };
}

function makeEvent(over: Partial<FreshnessEvidenceEvent> = {}): FreshnessEvidenceEvent {
  return {
    id: over.id ?? "evt-1",
    commitSha: over.commitSha ?? "abc1234567890",
    ref: over.ref ?? "refs/heads/main",
    authorLogin: "authorLogin" in over ? (over.authorLogin ?? null) : "alice",
    authorName: "authorName" in over ? (over.authorName ?? null) : null,
    authoredAt: over.authoredAt ?? new Date().toISOString(),
    prNumber: over.prNumber ?? null,
    source: over.source ?? "push",
    repoFullName: over.repoFullName ?? "acme/widgets",
  };
}

interface RenderArgs {
  events?: FreshnessEvidenceEvent[];
  signals?: FreshnessEvidenceSignal[];
  matchId?: string | null;
  matchStatus?: MatchStatus | null;
  matchConfidence?: number | null;
}

function renderList(args: RenderArgs = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>
        <FreshnessEvidenceList
          events={args.events ?? []}
          signals={args.signals ?? []}
          matchId={args.matchId}
          matchStatus={args.matchStatus}
          matchConfidence={args.matchConfidence}
        />
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

describe("FreshnessEvidenceList — author fallback", () => {
  it("renders @login when authorLogin is present", () => {
    renderList({
      signals: [makeSignal({ changeType: "endpoint_removed", authorLogin: "alice" })],
    });
    expect(screen.getByText(/@alice/)).toBeInTheDocument();
  });

  it("falls back to authorName when authorLogin is null", () => {
    renderList({
      events: [makeEvent({ authorLogin: null, authorName: "Alice Smith" })],
    });
    expect(screen.getByText(/Alice Smith/)).toBeInTheDocument();
    expect(screen.queryByText(/unknown author/i)).not.toBeInTheDocument();
  });

  it("omits the author phrase entirely when both login and name are null", () => {
    renderList({
      events: [makeEvent({ authorLogin: null, authorName: null })],
    });
    expect(screen.queryByText(/unknown author/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/^@/)).not.toBeInTheDocument();
  });
});

describe("FreshnessEvidenceList — spec before/after diff (P1)", () => {
  it("renders a 'Show diff' details element when a signal carries before/after fragments", () => {
    renderList({
      signals: [
        makeSignal({
          id: "sig-diff",
          changeType: "endpoint_removed",
          before: { method: "POST", path: "/orders" },
          after: null,
        }),
      ],
    });
    const diff = screen.getByTestId("spec-diff-sig-diff");
    expect(diff).toBeInTheDocument();
    expect(diff.textContent).toMatch(/Show diff/i);
    expect(diff.textContent).toMatch(/POST/);
  });

  it("hides the diff toggle when both before and after are null", () => {
    renderList({
      signals: [makeSignal({ id: "sig-empty", changeType: "endpoint_removed" })],
    });
    expect(screen.queryByTestId("spec-diff-sig-empty")).not.toBeInTheDocument();
  });
});

// S5.1 — BREAKING text pill rendered on breaking signal rows (a11y).
describe("FreshnessEvidenceList — BREAKING pill (S5.1)", () => {
  it("renders a BREAKING text pill on endpoint_removed signals (a breaking type)", () => {
    renderList({ signals: [makeSignal({ changeType: "endpoint_removed" })] });
    expect(screen.getByTestId("breaking-pill")).toHaveTextContent(/breaking/i);
  });

  it("renders a BREAKING pill on every breaking type in the canonical set", () => {
    const breakingTypes: SpecChangeType[] = [
      "endpoint_removed",
      "param_required_added",
      "response_shape_changed",
      "auth_requirement_changed",
      "schema_field_type_changed",
    ];
    for (const t of breakingTypes) {
      const { unmount } = renderList({
        signals: [makeSignal({ id: `sig-${t}`, changeType: t })],
      });
      expect(screen.getByTestId("breaking-pill")).toBeInTheDocument();
      unmount();
    }
  });

  it("does NOT render a BREAKING pill on non-breaking types", () => {
    const nonBreaking: SpecChangeType[] = [
      "endpoint_added",
      "param_added",
      "param_removed",
      "schema_field_added",
      "schema_field_removed",
    ];
    for (const t of nonBreaking) {
      const { unmount } = renderList({
        signals: [makeSignal({ id: `sig-${t}`, changeType: t })],
      });
      expect(screen.queryByTestId("breaking-pill")).not.toBeInTheDocument();
      unmount();
    }
  });
});

// S5.2 — caveat banner when match is auto_linked + confidence < 0.70.
describe("FreshnessEvidenceList — match-confidence caveat banner (S5.2)", () => {
  beforeEach(() => mockApiPost.mockClear());

  it("renders the banner when auto_linked AND confidence < 70", () => {
    renderList({
      signals: [makeSignal({ changeType: "endpoint_removed" })],
      matchId: "m1",
      matchStatus: "auto_linked",
      matchConfidence: 62,
    });
    const banner = screen.getByTestId("match-confidence-caveat");
    expect(banner).toHaveTextContent(/auto-linked match/i);
    expect(banner).toHaveTextContent(/0\.62/);
  });

  it("does NOT render the banner for confirmed matches (no caveat needed)", () => {
    renderList({
      signals: [makeSignal({ changeType: "endpoint_removed" })],
      matchId: "m1",
      matchStatus: "confirmed",
      matchConfidence: 95,
    });
    expect(screen.queryByTestId("match-confidence-caveat")).not.toBeInTheDocument();
  });

  it("does NOT render the banner for auto_linked at or above the threshold", () => {
    renderList({
      signals: [makeSignal({ changeType: "endpoint_removed" })],
      matchId: "m1",
      matchStatus: "auto_linked",
      matchConfidence: 70,
    });
    expect(screen.queryByTestId("match-confidence-caveat")).not.toBeInTheDocument();
  });

  it("does NOT render the banner when match props are absent (no match in flight)", () => {
    renderList({ signals: [makeSignal({ changeType: "endpoint_removed" })] });
    expect(screen.queryByTestId("match-confidence-caveat")).not.toBeInTheDocument();
  });

  it("clicking the banner's Confirm button fires the approve mutation", async () => {
    renderList({
      signals: [makeSignal({ changeType: "endpoint_removed" })],
      matchId: "match-zzz",
      matchStatus: "auto_linked",
      matchConfidence: 55,
    });
    fireEvent.click(screen.getByTestId("match-confidence-caveat-confirm"));
    await waitFor(() => expect(mockApiPost).toHaveBeenCalledTimes(1));
    expect(mockApiPost.mock.calls[0]![0]).toBe("/api/v1/matches/match-zzz/approve");
  });
});

// S5.3 — contextualized empty state.
describe("FreshnessEvidenceList — contextualized empty state (S5.3)", () => {
  beforeEach(() => mockApiPost.mockClear());

  it("unmapped match: tells reviewer to confirm the link first", () => {
    renderList({ matchId: "m1", matchStatus: "unmapped" });
    expect(screen.getByTestId("evidence-empty-unmapped")).toHaveTextContent(
      /confidence too low/i,
    );
  });

  it("needs_review match: same 'confirm first' empty state", () => {
    renderList({ matchId: "m1", matchStatus: "needs_review" });
    expect(screen.getByTestId("evidence-empty-unmapped")).toBeInTheDocument();
  });

  it("auto_linked match with no evidence: shows the 'confirm link' affordance", async () => {
    renderList({ matchId: "match-abc", matchStatus: "auto_linked", matchConfidence: 85 });
    expect(screen.getByTestId("evidence-empty-auto")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("evidence-empty-auto-confirm"));
    await waitFor(() => expect(mockApiPost).toHaveBeenCalledTimes(1));
    expect(mockApiPost.mock.calls[0]![0]).toBe("/api/v1/matches/match-abc/approve");
  });

  it("confirmed match with no evidence yet: keeps the original generic copy", () => {
    renderList({ matchId: "m1", matchStatus: "confirmed", matchConfidence: 95 });
    expect(screen.getByTestId("evidence-empty-default")).toHaveTextContent(
      /no supporting evidence recorded/i,
    );
  });

  it("no match attached at all: keeps the original generic copy", () => {
    renderList();
    expect(screen.getByTestId("evidence-empty-default")).toBeInTheDocument();
  });
});
