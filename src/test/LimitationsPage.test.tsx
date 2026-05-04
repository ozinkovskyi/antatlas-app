import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import LimitationsPage from "../pages/LimitationsPage";

// LimitationsPage is the customer-facing transparency page enumerating
// what the freshness algorithm cannot detect. The page has no data
// fetching, no routing, no auth — pure presentational. Tests focus on
// what shipped after the recent two refactors:
//   • P3.B.5 entries (param/response/auth + method-only) removed
//   • the redundant single-value "By design" badge removed
// A regression on either of these would slip past CI without this file
// (the page wasn't tested before).

describe("LimitationsPage", () => {
  it("renders the page header and the 'doesn't use LLM as ground truth' callout", () => {
    render(<LimitationsPage />);

    expect(
      screen.getByRole("heading", { level: 1, name: /What AntAtlas does not detect/i }),
    ).toBeInTheDocument();
    // Callout box mentions deterministic signals, not LLM ground truth.
    expect(screen.getByText(/deterministic signals/i)).toBeInTheDocument();
    expect(screen.getByText(/never use LLM output as ground truth/i)).toBeInTheDocument();
  });

  it("lists every current limitation as a separate row with title + detail", () => {
    render(<LimitationsPage />);

    // Each limitation is an <h2> inside its own <li>. The 7 known titles —
    // change requires a deliberate edit, not a silent removal.
    const expectedTitles = [
      "Behavior-only changes that preserve the contract",
      "Cross-repo schema breakage",
      "Renamed concepts and terminology drift",
      "Documentation that promises features that don't exist yet",
      "Repos without an OpenAPI / AsyncAPI spec",
      "Wrong-repo doc-code match",
      "Comment-only and formatting edits in API files",
    ];
    for (const title of expectedTitles) {
      expect(
        screen.getByRole("heading", { level: 2, name: title }),
      ).toBeInTheDocument();
    }
    // Exactly 7 — guards against accidental dupes or stragglers.
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(7);
  });

  it("does NOT render the obsolete entries that shipped via P3.B.5", () => {
    render(<LimitationsPage />);
    // Param/response/auth detection shipped — copy must not say it's pending.
    expect(
      screen.queryByText(/Param, response, and auth changes/i),
    ).not.toBeInTheDocument();
    // Method-only changes — same: shipped via the per-method endpoint key.
    expect(
      screen.queryByText(/Method-only changes on an existing path/i),
    ).not.toBeInTheDocument();
  });

  it("does NOT render any 'By design' / 'Phase 2' / 'Pending' status badge", () => {
    render(<LimitationsPage />);
    // After the badge removal, every limitation row is just heading + paragraph.
    // None of the old status labels should appear anywhere on the page.
    expect(screen.queryByText(/^By design$/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Phase 2$/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Pending$/)).not.toBeInTheDocument();
  });

  it("rewords the cross-repo limitation away from the obsolete 'planned for Phase 2' promise", () => {
    render(<LimitationsPage />);
    const detail = screen.getByText(/Cross-repo dependency tracking would require/i);
    expect(detail).toBeInTheDocument();
    // The old copy claimed Phase 2 would deliver this; Phase 2 shipped without it.
    expect(detail.textContent ?? "").not.toMatch(/planned for Phase 2/i);
  });

  it("renders a footer that's been freshly reviewed (date + 'file it with' nudge)", () => {
    render(<LimitationsPage />);
    // Footer carries the 2026-05-04 review timestamp set during P3.B.5 cleanup.
    expect(screen.getByText(/Last reviewed 2026-05-04/)).toBeInTheDocument();
    expect(
      screen.getByText(/file it with the AntAtlas team/i),
    ).toBeInTheDocument();
  });

  it("points users back to Settings → Freshness tuning for the comment-only / formatting noise", () => {
    render(<LimitationsPage />);
    // The "comment-only edits" entry tells users where to tune away the noise.
    // Wording match is loose so a small rephrase doesn't break the test.
    expect(
      screen.getByText(/Settings.*Freshness tuning/i),
    ).toBeInTheDocument();
  });
});
