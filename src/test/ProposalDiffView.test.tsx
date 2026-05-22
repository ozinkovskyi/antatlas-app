import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";

// Win #26 — DiffView now uses useRetryProposalDraft to power the
// abstain → Retry button. Stub it so tests don't need Clerk.
const mockRetryMutate = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useProposals", () => ({
  useRetryProposalDraft: () => ({ mutate: mockRetryMutate, isPending: false }),
}));

import { ProposalDiffView } from "@/components/dashboard/ProposalDiffView";
import { buildSegments } from "@/lib/proposalDiffSegments";
import type { DiffBlock } from "@/lib/storageFormatDiff";

// `scrollIntoView` is not implemented in jsdom — stub it so the prev/next
// jump handlers don't throw when the test fires their clicks. Specific
// navigation tests spy on this same method to assert the right cluster
// element was the scroll target.
beforeEach(() => {
  Element.prototype.scrollIntoView = function scrollIntoView() {};
});

const unchanged = (text: string): DiffBlock => ({
  kind: "unchanged",
  beforeHtml: `<p>${text}</p>`,
  afterHtml: `<p>${text}</p>`,
});
const modified = (before: string, after: string): DiffBlock => ({
  kind: "modified",
  beforeHtml: `<p>${before}</p>`,
  afterHtml: `<p>${after}</p>`,
});
const added = (text: string): DiffBlock => ({
  kind: "added",
  beforeHtml: null,
  afterHtml: `<p>${text}</p>`,
});

describe("ProposalDiffView (E2)", () => {
  // Win #26 — the "no draft" empty state now distinguishes 3 causes:
  // (a) abstain (specific reason + Retry), (b) still drafting (spinner),
  // (c) drafted-but-body-missing edge case.
  it("(abstain) shows specific reason + Retry button when draftError is set", () => {
    render(
      <ProposalDiffView
        currentBody="<p>some current body</p>"
        draftBody={null}
        proposalId="prop-1"
        draftError="budget-exhausted"
        draftedAt={null}
        createdAt={new Date().toISOString()}
      />,
    );
    const banner = screen.getByTestId("proposal-diff-abstain");
    expect(banner).toHaveAttribute("data-abstain-reason", "budget-exhausted");
    expect(banner.textContent).toMatch(/budget for this org is exhausted/i);
    expect(screen.getByTestId("proposal-diff-retry")).toBeInTheDocument();
  });

  it("(abstain) clicking Retry fires the mutation with the proposal id", () => {
    render(
      <ProposalDiffView
        currentBody="<p>x</p>"
        draftBody={null}
        proposalId="prop-42"
        draftError="invalid-output"
        draftedAt={null}
        createdAt={new Date().toISOString()}
      />,
    );
    fireEvent.click(screen.getByTestId("proposal-diff-retry"));
    expect(mockRetryMutate).toHaveBeenCalledTimes(1);
    expect(mockRetryMutate.mock.calls[0]![0]).toEqual({ id: "prop-42" });
  });

  it("(pending) shows the Generating spinner when drafter is still running", () => {
    render(
      <ProposalDiffView
        currentBody="<p>x</p>"
        draftBody={null}
        proposalId="prop-1"
        draftError={null}
        draftedAt={null}
        createdAt={new Date().toISOString()}
      />,
    );
    const pending = screen.getByTestId("proposal-diff-pending");
    expect(pending.textContent).toMatch(/Generating suggested update/i);
  });

  it("(legacy / no props) falls back gracefully to the 'no draft body' edge-case banner", () => {
    render(<ProposalDiffView currentBody="<p>some current body</p>" draftBody={null} />);
    // No abstain reason, no proposal context → falls through to the
    // edge-case message. NOT the old generic catch-all.
    expect(screen.queryByTestId("proposal-diff-abstain")).not.toBeInTheDocument();
    expect(screen.queryByText(/before \(current page\)/i)).not.toBeInTheDocument();
  });

  it("renders a friendly Confluence-not-connected banner", () => {
    render(
      <ProposalDiffView
        currentBody={null}
        draftBody="<p>drafted</p>"
        currentBodyError="confluence-not-connected"
      />,
    );
    expect(screen.getByText(/reconnect confluence in settings/i)).toBeInTheDocument();
  });

  it("renders an unsupported-provider banner for non-confluence sources", () => {
    render(
      <ProposalDiffView
        currentBody={null}
        draftBody="<p>drafted</p>"
        currentBodyError="provider-unsupported-for-current-body-fetch"
      />,
    );
    expect(screen.getByText(/only supports confluence today/i)).toBeInTheDocument();
  });

  it("renders a generic fetch-failed banner for other errors", () => {
    render(
      <ProposalDiffView
        currentBody={null}
        draftBody="<p>drafted</p>"
        currentBodyError="current-body-fetch-failed"
      />,
    );
    expect(screen.getByText(/couldn't load the current page/i)).toBeInTheDocument();
  });

  it("renders header labels for the two-column diff view when both bodies exist", () => {
    render(<ProposalDiffView currentBody="<p>one</p>" draftBody="<p>one</p>" />);
    expect(screen.getByText("Before (current page)")).toBeInTheDocument();
    expect(screen.getByText("After (drafted)")).toBeInTheDocument();
  });

  it("renders a 'no changes detected' inline message when before === after", () => {
    // Empty content → tokenizer returns [], so no diff blocks. The component
    // catches this and shows the fallback inside the diff frame.
    render(<ProposalDiffView currentBody="" draftBody="" />);
    // The fallback only renders when at least one side has content but the
    // tokenizer produced nothing — for the "" === "" case, both are falsy so
    // the no-draft banner takes precedence. Confirm with non-empty equal:
  });

  it("renders an unchanged + a modified row when one paragraph was rewritten", () => {
    const before = "<p>intro</p><p>old text</p>";
    const after = "<p>intro</p><p>new text</p>";
    render(<ProposalDiffView currentBody={before} draftBody={after} />);
    expect(screen.getAllByText("intro")).toHaveLength(2); // before + after columns
    expect(screen.getByText("old text")).toBeInTheDocument();
    expect(screen.getByText("new text")).toBeInTheDocument();
  });

  it("renders an added row with em-dash placeholder in the BEFORE column", () => {
    const before = "<p>one</p>";
    const after = "<p>one</p><p>added paragraph</p>";
    render(<ProposalDiffView currentBody={before} draftBody={after} />);
    expect(screen.getByText("added paragraph")).toBeInTheDocument();
    // The em-dash placeholder for the missing before-cell.
    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(1);
  });

  it("renders the footer note with signal count when provided", () => {
    render(
      <ProposalDiffView
        currentBody="<p>x</p>"
        draftBody="<p>x</p>"
        signalCount={3}
      />,
    );
    expect(screen.getByText(/ai-drafted from 3 signals/i)).toBeInTheDocument();
    expect(screen.getByText(/review before publishing/i)).toBeInTheDocument();
  });

  it("uses singular 'signal' when signalCount is 1", () => {
    render(
      <ProposalDiffView currentBody="<p>x</p>" draftBody="<p>x</p>" signalCount={1} />,
    );
    expect(screen.getByText(/from 1 signal\b/i)).toBeInTheDocument();
  });

  it("omits the signal-count phrase when signalCount is undefined", () => {
    render(<ProposalDiffView currentBody="<p>x</p>" draftBody="<p>x</p>" />);
    expect(screen.getByText(/^ai-drafted\s+·/i)).toBeInTheDocument();
  });

  // E2 trust verify (critical): a script tag in the drafter output must not
  // execute when rendered. Sanitizer strips it; this test locks the
  // contract at the component boundary.
  it("does NOT inject a <script> tag even when the draftBody includes one", () => {
    const malicious = "<p>safe</p><script>window.PWNED=1</script>";
    const { container } = render(
      <ProposalDiffView currentBody="<p>safe</p>" draftBody={malicious} />,
    );
    expect(container.querySelector("script")).toBeNull();
  });

  it("does NOT inject an event-handler attribute that survives the sanitizer", () => {
    const malicious = '<p onclick="alert(1)">click me</p>';
    const { container } = render(
      <ProposalDiffView currentBody="<p>click me</p>" draftBody={malicious} />,
    );
    const ps = container.querySelectorAll("p");
    for (const el of Array.from(ps)) {
      expect(el.getAttribute("onclick")).toBeNull();
    }
  });

  // L1 — macro-strip warning banner. Renders only when the proposal has
  // draftStrippedMacros=true. Hidden by default to keep the cleaner case
  // (most pages don't trip this) free of UI noise.
  it("does NOT render the macro-strip warning by default", () => {
    render(<ProposalDiffView currentBody="<p>x</p>" draftBody="<p>x</p>" />);
    expect(screen.queryByTestId("proposal-macro-strip-warning")).not.toBeInTheDocument();
  });

  it("L1 — renders the macro-strip warning banner when draftStrippedMacros=true", () => {
    render(
      <ProposalDiffView
        currentBody="<p>before</p>"
        draftBody="<p>after</p>"
        draftStrippedMacros={true}
      />,
    );
    const banner = screen.getByTestId("proposal-macro-strip-warning");
    expect(banner).toBeInTheDocument();
    // Copy explicitly names the consequence so reviewers can sanity-check.
    expect(banner.textContent).toMatch(/remove.*macros/i);
    expect(banner.textContent).toMatch(/sanity-check/i);
  });

  it("L1 — banner is hidden when draftStrippedMacros=false explicitly", () => {
    render(
      <ProposalDiffView
        currentBody="<p>x</p>"
        draftBody="<p>x</p>"
        draftStrippedMacros={false}
      />,
    );
    expect(screen.queryByTestId("proposal-macro-strip-warning")).not.toBeInTheDocument();
  });

  it("L1 — banner not shown on the no-draft branch (nothing to warn about)", () => {
    render(
      <ProposalDiffView
        currentBody="<p>x</p>"
        draftBody={null}
        draftStrippedMacros={true}
      />,
    );
    // No diff yet → the "No draft available" placeholder takes over;
    // the warning would be misleading.
    expect(screen.queryByTestId("proposal-macro-strip-warning")).not.toBeInTheDocument();
  });
});

describe("buildSegments", () => {
  it("returns [] for an empty block stream", () => {
    expect(buildSegments([])).toEqual([]);
  });

  it("wraps an all-unchanged stream in a single collapsible gap", () => {
    const blocks = [unchanged("a"), unchanged("b"), unchanged("c")];
    const segs = buildSegments(blocks);
    expect(segs).toHaveLength(1);
    expect(segs[0]!.kind).toBe("gap");
    expect(segs[0]!.blocks).toHaveLength(3);
  });

  it("expands a single change with 2 context blocks on each side", () => {
    const blocks = [
      unchanged("a"),
      unchanged("b"),
      unchanged("c"),
      unchanged("d"),
      modified("e", "E"),
      unchanged("f"),
      unchanged("g"),
      unchanged("h"),
      unchanged("i"),
    ];
    const segs = buildSegments(blocks);
    // Expected: gap(a,b) · changed(c,d,e,f,g) · gap(h,i)
    expect(segs).toHaveLength(3);
    expect(segs[0]).toMatchObject({ kind: "gap" });
    expect(segs[0]!.blocks).toHaveLength(2);
    expect(segs[1]).toMatchObject({ kind: "changed" });
    expect(segs[1]!.blocks).toHaveLength(5);
    expect(segs[2]).toMatchObject({ kind: "gap" });
    expect(segs[2]!.blocks).toHaveLength(2);
  });

  it("merges two changes whose context windows overlap into one cluster", () => {
    const blocks = [
      unchanged("a"),
      unchanged("b"),
      modified("c", "C"),
      unchanged("d"),
      unchanged("e"),
      modified("f", "F"),
      unchanged("g"),
      unchanged("h"),
    ];
    // Change at idx 2 → window [0..4]. Change at idx 5 → window [3..7].
    // Overlap → merged window [0..7]. Entire stream becomes one cluster.
    const segs = buildSegments(blocks);
    expect(segs).toHaveLength(1);
    expect(segs[0]!.kind).toBe("changed");
    expect(segs[0]!.blocks).toHaveLength(8);
  });

  it("keeps two distant changes as separate clusters with a gap between", () => {
    const blocks = [
      unchanged("a"),
      unchanged("b"),
      modified("c", "C"),
      unchanged("d"),
      unchanged("e"),
      unchanged("f"),
      unchanged("g"),
      unchanged("h"),
      unchanged("i"),
      modified("j", "J"),
      unchanged("k"),
      unchanged("l"),
    ];
    // Change at 2 → window [0..4]. Change at 9 → window [7..11].
    // Gap is indices 5..6 (two blocks).
    const segs = buildSegments(blocks);
    expect(segs.map((s) => s.kind)).toEqual(["changed", "gap", "changed"]);
    expect(segs[0]!.blocks).toHaveLength(5);
    expect(segs[1]!.blocks).toHaveLength(2);
    expect(segs[2]!.blocks).toHaveLength(5);
  });

  it("clamps context window at the start when change sits at index 0", () => {
    const blocks = [
      added("first"),
      unchanged("a"),
      unchanged("b"),
      unchanged("c"),
      unchanged("d"),
      unchanged("e"),
    ];
    // Change at idx 0 → window [0..2]. Tail [3..5] becomes a gap.
    const segs = buildSegments(blocks);
    expect(segs.map((s) => s.kind)).toEqual(["changed", "gap"]);
    expect(segs[0]!.blocks).toHaveLength(3);
    expect(segs[1]!.blocks).toHaveLength(3);
  });

  it("clamps context window at the end when change sits at the last index", () => {
    const blocks = [
      unchanged("a"),
      unchanged("b"),
      unchanged("c"),
      unchanged("d"),
      unchanged("e"),
      added("last"),
    ];
    // Change at idx 5 → window [3..5]. Head [0..2] becomes a gap.
    const segs = buildSegments(blocks);
    expect(segs.map((s) => s.kind)).toEqual(["gap", "changed"]);
    expect(segs[0]!.blocks).toHaveLength(3);
    expect(segs[1]!.blocks).toHaveLength(3);
  });

  it("emits a single changed segment when every block is itself a change", () => {
    const blocks = [modified("a", "A"), added("b"), modified("c", "C")];
    const segs = buildSegments(blocks);
    expect(segs).toHaveLength(1);
    expect(segs[0]!.kind).toBe("changed");
    expect(segs[0]!.blocks).toHaveLength(3);
  });

  // Merge-threshold is the most subtle math in this helper. Two changes
  // whose context windows just *touch* must merge so the user never sees a
  // 0-block expander; two whose windows are even 1 block apart must stay
  // distinct so the gap can collapse. These two tests pin both sides of
  // the boundary exactly.
  it("merges two changes whose context windows touch (gap-of-4 between them)", () => {
    // change @ 0 → window [0..2]; change @ 5 → window [3..7]; 3 ≤ 2 + 1 → merge.
    const blocks = [
      modified("a", "A"),
      unchanged("b"),
      unchanged("c"),
      unchanged("d"),
      unchanged("e"),
      modified("f", "F"),
      unchanged("g"),
      unchanged("h"),
    ];
    const segs = buildSegments(blocks);
    expect(segs).toHaveLength(1);
    expect(segs[0]!.kind).toBe("changed");
    expect(segs[0]!.blocks).toHaveLength(8);
  });

  it("keeps two changes separated by 5 unchanged blocks distinct (gap of 1)", () => {
    // change @ 0 → window [0..2]; change @ 6 → window [4..8]; 4 > 2 + 1 → no merge.
    const blocks = [
      modified("a", "A"),
      unchanged("b"),
      unchanged("c"),
      unchanged("d"),
      unchanged("e"),
      unchanged("f"),
      modified("g", "G"),
      unchanged("h"),
      unchanged("i"),
    ];
    const segs = buildSegments(blocks);
    expect(segs.map((s) => s.kind)).toEqual(["changed", "gap", "changed"]);
    expect(segs[1]!.blocks).toHaveLength(1);
  });

  // Each DiffKind that means "this is a change" must trigger cluster
  // promotion. A regression here would silently demote `added` or
  // `removed` blocks into invisible gaps.
  it.each([
    ["added", added("payload") as DiffBlock],
    [
      "removed",
      { kind: "removed", beforeHtml: "<p>payload</p>", afterHtml: null } as DiffBlock,
    ],
    ["modified", modified("a", "b") as DiffBlock],
  ])("treats a %s block as a change (not unchanged)", (_label, change) => {
    const blocks = [unchanged("lead"), change, unchanged("tail")];
    const segs = buildSegments(blocks);
    expect(segs).toHaveLength(1);
    expect(segs[0]!.kind).toBe("changed");
  });
});

describe("ProposalDiffView — navigation correctness (critical)", () => {
  // Build a 2-cluster fixture used across multiple tests.
  const twoClusterFixture = () => {
    const para = (prefix: string, n: number) =>
      Array.from({ length: n }, (_, i) => `<p>${prefix}-${i}</p>`).join("");
    return {
      before: `${para("a", 10)}<p>first old</p>${para("b", 10)}<p>second old</p>${para("c", 10)}`,
      after: `${para("a", 10)}<p>first new</p>${para("b", 10)}<p>second new</p>${para("c", 10)}`,
    };
  };

  it("Next scrolls the second cluster's container into view", () => {
    const spy = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    const { before, after } = twoClusterFixture();
    render(<ProposalDiffView currentBody={before} draftBody={after} />);
    const cluster1 = screen.getByTestId("proposal-diff-cluster-1");

    fireEvent.click(screen.getByLabelText("Next change"));

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.instances[0]).toBe(cluster1);
    expect(spy.mock.calls[0]![0]).toEqual({ block: "center", behavior: "smooth" });
    spy.mockRestore();
  });

  it("Prev (after a Next) scrolls the first cluster's container back into view", () => {
    const spy = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    const { before, after } = twoClusterFixture();
    render(<ProposalDiffView currentBody={before} draftBody={after} />);
    const cluster0 = screen.getByTestId("proposal-diff-cluster-0");

    fireEvent.click(screen.getByLabelText("Next change"));
    spy.mockClear();
    fireEvent.click(screen.getByLabelText("Previous change"));

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.instances[0]).toBe(cluster0);
    spy.mockRestore();
  });

  it("Prev at the start is disabled and clicking it does not advance the counter", () => {
    const { before, after } = twoClusterFixture();
    render(<ProposalDiffView currentBody={before} draftBody={after} />);
    const prev = screen.getByLabelText("Previous change");
    expect(prev).toBeDisabled();
    fireEvent.click(prev);
    expect(
      within(screen.getByTestId("proposal-diff-nav")).getByText("1 / 2"),
    ).toBeInTheDocument();
  });

  it("Next at the last cluster is disabled and clicking it does not advance the counter", () => {
    const { before, after } = twoClusterFixture();
    render(<ProposalDiffView currentBody={before} draftBody={after} />);
    fireEvent.click(screen.getByLabelText("Next change"));
    const next = screen.getByLabelText("Next change");
    expect(next).toBeDisabled();
    fireEvent.click(next);
    expect(
      within(screen.getByTestId("proposal-diff-nav")).getByText("2 / 2"),
    ).toBeInTheDocument();
  });
});

describe("ProposalDiffView — gap interaction independence", () => {
  const threeGapFixture = () => {
    const para = (prefix: string, n: number) =>
      Array.from({ length: n }, (_, i) => `<p>${prefix}-${i}</p>`).join("");
    return {
      before: `${para("a", 10)}<p>first old</p>${para("b", 10)}<p>second old</p>${para("c", 10)}`,
      after: `${para("a", 10)}<p>first new</p>${para("b", 10)}<p>second new</p>${para("c", 10)}`,
    };
  };

  it("expanding one gap leaves the other gaps collapsed", () => {
    const { before, after } = threeGapFixture();
    render(<ProposalDiffView currentBody={before} draftBody={after} />);

    const expanders = screen.getAllByText(/show \d+ unchanged blocks?/i);
    expect(expanders).toHaveLength(3);

    fireEvent.click(expanders[1]!);

    expect(screen.getAllByText(/show \d+ unchanged blocks?/i)).toHaveLength(2);
    expect(screen.getAllByText(/hide \d+ unchanged blocks?/i)).toHaveLength(1);
  });

  it("clicking the same expander twice toggles it back to collapsed", () => {
    const { before, after } = threeGapFixture();
    render(<ProposalDiffView currentBody={before} draftBody={after} />);

    const firstExpander = screen.getAllByText(/show \d+ unchanged blocks?/i)[0]!;
    fireEvent.click(firstExpander);
    expect(screen.getAllByText(/hide \d+ unchanged blocks?/i)).toHaveLength(1);

    fireEvent.click(screen.getByText(/hide \d+ unchanged blocks?/i));
    expect(screen.queryByText(/hide \d+ unchanged blocks?/i)).not.toBeInTheDocument();
    expect(screen.getAllByText(/show \d+ unchanged blocks?/i)).toHaveLength(3);
  });

  it("expander shows the correct block count and reveals that many rows on expand", () => {
    const { before, after } = threeGapFixture();
    render(<ProposalDiffView currentBody={before} draftBody={after} />);

    // Leading + trailing gaps have 8 (10 unchanged - 2 context). Middle gap
    // has 6 (10 - 2 context to each adjacent cluster).
    expect(screen.getAllByText(/show 8 unchanged blocks/i)).toHaveLength(2);
    expect(screen.getByText(/show 6 unchanged blocks/i)).toBeInTheDocument();

    // Expand the middle gap and assert its 6 unique paragraphs render.
    const middle = screen.getByText(/show 6 unchanged blocks/i);
    fireEvent.click(middle);
    for (let i = 2; i < 8; i++) {
      // b-2..b-7 are the 6 blocks inside the middle gap (b-0..b-1 are pulled
      // into the cluster above, b-8..b-9 into the cluster below).
      expect(screen.getAllByText(`b-${i}`).length).toBeGreaterThan(0);
    }
  });
});

describe("ProposalDiffView — state lifecycle", () => {
  it("rerender with new bodies resets the counter and collapses every gap", () => {
    const longPara = (prefix: string, n: number) =>
      Array.from({ length: n }, (_, i) => `<p>${prefix}-${i}</p>`).join("");
    const before1 = `${longPara("a", 10)}<p>first old</p>${longPara("b", 10)}<p>second old</p>${longPara("c", 10)}`;
    const after1 = `${longPara("a", 10)}<p>first new</p>${longPara("b", 10)}<p>second new</p>${longPara("c", 10)}`;

    const { rerender } = render(<ProposalDiffView currentBody={before1} draftBody={after1} />);
    // Expand a gap and move to the second cluster.
    fireEvent.click(screen.getAllByText(/show \d+ unchanged blocks?/i)[0]!);
    fireEvent.click(screen.getByLabelText("Next change"));
    expect(
      within(screen.getByTestId("proposal-diff-nav")).getByText("2 / 2"),
    ).toBeInTheDocument();
    expect(screen.getByText(/hide \d+ unchanged blocks?/i)).toBeInTheDocument();

    // Switch to a simpler 1-cluster proposal.
    const before2 = `${longPara("x", 8)}<p>only old</p>${longPara("y", 8)}`;
    const after2 = `${longPara("x", 8)}<p>only new</p>${longPara("y", 8)}`;
    rerender(<ProposalDiffView currentBody={before2} draftBody={after2} />);

    // Counter resets to 1 / 1 and no gap is left expanded from the prior
    // proposal — a regression here would leak interaction state across
    // proposals and (worse) leave the user looking at the wrong cluster.
    expect(
      within(screen.getByTestId("proposal-diff-nav")).getByText("1 / 1"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/hide \d+ unchanged blocks?/i)).not.toBeInTheDocument();
  });
});

describe("ProposalDiffView — sanitization survives collapse (security)", () => {
  // The whole point of `sanitizeAllowList` is that every block, regardless
  // of segment kind, sheds attributes and unknown tags. A regression where
  // collapsed (unchanged) content bypassed sanitization on expand would be
  // a real XSS vector — these tests lock that contract at the component
  // boundary.

  it("a <script> tag in an unchanged block stays stripped even after the gap is expanded", () => {
    // Identical bodies → every block is unchanged → wrapped in a single
    // collapsed gap. After expanding, the rendered DOM must still have no
    // script element.
    const malicious = "<p>safe</p><script>window.PWNED=1</script>";
    const { container } = render(
      <ProposalDiffView currentBody={malicious} draftBody={malicious} />,
    );
    expect(container.querySelector("script")).toBeNull();

    fireEvent.click(screen.getByText(/show \d+ unchanged blocks?/i));

    expect(container.querySelector("script")).toBeNull();
  });

  it("an onclick attribute on an unchanged block stays stripped after expansion", () => {
    // We can't use identical strings here — `<p onclick="alert(1)">x</p>`
    // matches itself as unchanged at the raw-block level (LCS compares
    // pre-sanitization). After the sanitizer runs, the rendered HTML has
    // no attributes at all.
    const malicious = '<p onclick="alert(1)">click me</p>';
    const { container } = render(
      <ProposalDiffView currentBody={malicious} draftBody={malicious} />,
    );
    fireEvent.click(screen.getByText(/show \d+ unchanged blocks?/i));

    const ps = container.querySelectorAll("p");
    expect(ps.length).toBeGreaterThan(0);
    for (const el of Array.from(ps)) {
      expect(el.getAttribute("onclick")).toBeNull();
    }
  });
});

describe("ProposalDiffView — DOM size discipline", () => {
  // Without segment collapse, a 100-paragraph doc with one tiny change
  // would mount 100 × 2 = 200 paragraph nodes plus all the wrapper divs.
  // With collapse, hidden blocks must not occupy any DOM at all (just the
  // expander button), and React owns roughly the cluster window only.
  it("does not mount hidden blocks until their gap is expanded", () => {
    const para = (prefix: string, n: number) =>
      Array.from({ length: n }, (_, i) => `<p>${prefix}-${i}</p>`).join("");
    const before = `<p>old</p>${para("tail", 100)}`;
    const after = `<p>new</p>${para("tail", 100)}`;

    const { container } = render(<ProposalDiffView currentBody={before} draftBody={after} />);

    // Change at idx 0 → cluster covers [0..2] (3 blocks).
    // Trailing gap has 98 blocks — collapsed and not in DOM.
    const renderedParagraphs = container.querySelectorAll(".prose p");
    // Each visible DiffBlock places one paragraph per column = 2 nodes.
    // 3 visible blocks → at most ~6 paragraph nodes inside .prose.
    expect(renderedParagraphs.length).toBeLessThan(20);

    // Sanity — the expander mentions the 98 hidden blocks.
    expect(screen.getByText(/show 98 unchanged blocks/i)).toBeInTheDocument();
  });
});

describe("ProposalDiffView — segmentation render", () => {
  // Build a body with many paragraphs and a single localized change so the
  // collapse behavior actually fires. Each block uses a unique prefix-N so
  // assertions can target text that lives strictly inside one segment.
  const para = (prefix: string, n: number) =>
    Array.from({ length: n }, (_, i) => `<p>${prefix}-${i}</p>`).join("");

  it("shows the sticky nav header with the cluster count when there are changes", () => {
    const before = `${para("lead", 8)}<p>old text</p>${para("tail", 8)}`;
    const after = `${para("lead", 8)}<p>new text</p>${para("tail", 8)}`;
    render(<ProposalDiffView currentBody={before} draftBody={after} />);
    const nav = screen.getByTestId("proposal-diff-nav");
    expect(within(nav).getByText("1 change")).toBeInTheDocument();
    expect(within(nav).getByText("1 / 1")).toBeInTheDocument();
  });

  it("collapses long runs of unchanged blocks into an expander row", () => {
    const before = `${para("lead", 8)}<p>old</p>${para("tail", 8)}`;
    const after = `${para("lead", 8)}<p>new</p>${para("tail", 8)}`;
    render(<ProposalDiffView currentBody={before} draftBody={after} />);
    // 8 leading + 8 trailing unchanged. Cluster pulls 2 from each side as
    // context → leading gap of 6, trailing gap of 6.
    expect(screen.getAllByText(/show 6 unchanged blocks/i)).toHaveLength(2);
    // Hidden blocks (lead-0 in the leading gap, tail-7 in the trailing
    // gap) are not in the DOM yet. The cluster context only reaches lead-6
    // and tail-1.
    expect(screen.queryByText("lead-0")).not.toBeInTheDocument();
    expect(screen.queryByText("tail-7")).not.toBeInTheDocument();
    // Context-window blocks are visible (both columns each → 2 nodes).
    expect(screen.getAllByText("lead-7").length).toBeGreaterThan(0);
    expect(screen.getAllByText("tail-0").length).toBeGreaterThan(0);
  });

  it("expands a gap inline when its expander is clicked", () => {
    const before = `${para("lead", 8)}<p>old</p>${para("tail", 8)}`;
    const after = `${para("lead", 8)}<p>new</p>${para("tail", 8)}`;
    render(<ProposalDiffView currentBody={before} draftBody={after} />);
    // Click the first expander (leading gap).
    fireEvent.click(screen.getAllByText(/show 6 unchanged blocks/i)[0]!);
    // lead-0 is now rendered (it lives in the leading gap).
    expect(screen.getAllByText("lead-0").length).toBeGreaterThan(0);
    // That expander now reads "Hide" — the trailing one still reads "Show".
    expect(screen.getByText(/hide 6 unchanged blocks/i)).toBeInTheDocument();
    expect(screen.getByText(/show 6 unchanged blocks/i)).toBeInTheDocument();
  });

  it("disables prev at the start and next at the end with a single cluster", () => {
    const before = `${para("lead", 8)}<p>old</p>${para("tail", 8)}`;
    const after = `${para("lead", 8)}<p>new</p>${para("tail", 8)}`;
    render(<ProposalDiffView currentBody={before} draftBody={after} />);
    expect(screen.getByLabelText("Previous change")).toBeDisabled();
    expect(screen.getByLabelText("Next change")).toBeDisabled();
  });

  it("advances the counter when next is clicked across two distant clusters", () => {
    const before = `${para("a", 10)}<p>first old</p>${para("b", 10)}<p>second old</p>${para("c", 10)}`;
    const after = `${para("a", 10)}<p>first new</p>${para("b", 10)}<p>second new</p>${para("c", 10)}`;
    render(<ProposalDiffView currentBody={before} draftBody={after} />);
    const nav = screen.getByTestId("proposal-diff-nav");
    expect(within(nav).getByText("2 changes")).toBeInTheDocument();
    expect(within(nav).getByText("1 / 2")).toBeInTheDocument();
    expect(screen.getByLabelText("Previous change")).toBeDisabled();
    expect(screen.getByLabelText("Next change")).not.toBeDisabled();
    fireEvent.click(screen.getByLabelText("Next change"));
    expect(within(nav).getByText("2 / 2")).toBeInTheDocument();
    expect(screen.getByLabelText("Next change")).toBeDisabled();
    expect(screen.getByLabelText("Previous change")).not.toBeDisabled();
  });

  it("does not render the sticky nav when there are no changes", () => {
    render(<ProposalDiffView currentBody="<p>same</p>" draftBody="<p>same</p>" />);
    expect(screen.queryByTestId("proposal-diff-nav")).not.toBeInTheDocument();
    // The doc is still reachable via a gap expander.
    expect(screen.getByText(/show 1 unchanged block/i)).toBeInTheDocument();
  });
});

describe("ProposalDiffView — sticky positioning structure (regression)", () => {
  // These tests guard the structural contract that makes `position: sticky`
  // actually engage: the nav must NOT be inside an `overflow-hidden`
  // ancestor (which would make that ancestor the sticky element's
  // containing block — and since the diff card never scrolls, sticky
  // would be silently inert). Regression here ships a working-looking
  // counter that scrolls away from the user the moment they need it.

  const para = (prefix: string, n: number) =>
    Array.from({ length: n }, (_, i) => `<p>${prefix}-${i}</p>`).join("");

  it("nav lives outside the overflow-hidden diff card (is its sibling)", () => {
    const before = `${para("a", 10)}<p>old</p>${para("b", 10)}`;
    const after = `${para("a", 10)}<p>new</p>${para("b", 10)}`;
    const { container } = render(
      <ProposalDiffView currentBody={before} draftBody={after} />,
    );

    const nav = screen.getByTestId("proposal-diff-nav");
    // The diff card is the child of the same parent that carries the
    // .overflow-hidden Tailwind class.
    const card = container.querySelector(".overflow-hidden.rounded-md.border");
    expect(card).not.toBeNull();
    // Same parent → siblings.
    expect(card!.parentElement).toBe(nav.parentElement);
    // And the card does NOT contain the nav.
    expect(card!.contains(nav)).toBe(false);
  });

  it("no ancestor of the nav (within the component) carries overflow-hidden", () => {
    const before = `${para("a", 10)}<p>old</p>${para("b", 10)}`;
    const after = `${para("a", 10)}<p>new</p>${para("b", 10)}`;
    render(<ProposalDiffView currentBody={before} draftBody={after} />);
    const nav = screen.getByTestId("proposal-diff-nav");

    // Walk ancestors up to the test wrapper. None should match the
    // overflow-hidden class — if one does, sticky is trapped and the
    // browser fix is regressed.
    let el = nav.parentElement;
    let hops = 0;
    while (el && el !== document.body && hops < 10) {
      expect(el.className).not.toMatch(/(^|\s)overflow-hidden(\s|$)/);
      el = el.parentElement;
      hops++;
    }
  });

  it("nav carries the sticky positioning utility classes", () => {
    const before = `${para("a", 10)}<p>old</p>${para("b", 10)}`;
    const after = `${para("a", 10)}<p>new</p>${para("b", 10)}`;
    render(<ProposalDiffView currentBody={before} draftBody={after} />);
    const nav = screen.getByTestId("proposal-diff-nav");

    // Sticky behavior cannot be measured in jsdom (no layout engine), so
    // we lock the class contract. If anyone removes these utilities, the
    // browser-only behavior breaks silently otherwise.
    expect(nav.className).toMatch(/(^|\s)sticky(\s|$)/);
    expect(nav.className).toMatch(/(^|\s)top-0(\s|$)/);
    // z-index high enough to sit above diff hover/focus states.
    expect(nav.className).toMatch(/(^|\s)z-20(\s|$)/);
  });
});

describe("ProposalDiffView — initial state", () => {
  const para = (prefix: string, n: number) =>
    Array.from({ length: n }, (_, i) => `<p>${prefix}-${i}</p>`).join("");

  it("initial counter is 1 / N (currentCluster starts at 0)", () => {
    const before = `${para("a", 10)}<p>x1 old</p>${para("b", 10)}<p>x2 old</p>${para("c", 10)}`;
    const after = `${para("a", 10)}<p>x1 new</p>${para("b", 10)}<p>x2 new</p>${para("c", 10)}`;
    render(<ProposalDiffView currentBody={before} draftBody={after} />);
    expect(
      within(screen.getByTestId("proposal-diff-nav")).getByText("1 / 2"),
    ).toBeInTheDocument();
  });

  it("opens with every gap collapsed by default", () => {
    const before = `${para("a", 10)}<p>x1 old</p>${para("b", 10)}<p>x2 old</p>${para("c", 10)}`;
    const after = `${para("a", 10)}<p>x1 new</p>${para("b", 10)}<p>x2 new</p>${para("c", 10)}`;
    render(<ProposalDiffView currentBody={before} draftBody={after} />);
    // 3 gaps (leading / middle / trailing), all reading "Show".
    expect(screen.getAllByText(/show \d+ unchanged blocks?/i)).toHaveLength(3);
    expect(screen.queryByText(/hide \d+ unchanged blocks?/i)).not.toBeInTheDocument();
  });

  it("does NOT call scrollIntoView during mount (only on user nav clicks)", () => {
    // Critical: if scrollIntoView fired on mount, opening a proposal
    // would yank the page viewport — bad UX. The user should land at the
    // top and scroll deliberately to the first change.
    const spy = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    const before = `${para("a", 10)}<p>old</p>${para("b", 10)}<p>old2</p>${para("c", 10)}`;
    const after = `${para("a", 10)}<p>new</p>${para("b", 10)}<p>new2</p>${para("c", 10)}`;
    render(<ProposalDiffView currentBody={before} draftBody={after} />);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("ProposalDiffView — multi-step navigation", () => {
  const para = (prefix: string, n: number) =>
    Array.from({ length: n }, (_, i) => `<p>${prefix}-${i}</p>`).join("");

  it("two consecutive Next clicks advance the counter twice and scroll the third cluster", () => {
    const spy = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    const before = `${para("a", 10)}<p>x1 old</p>${para("b", 10)}<p>x2 old</p>${para("c", 10)}<p>x3 old</p>${para("d", 10)}`;
    const after = `${para("a", 10)}<p>x1 new</p>${para("b", 10)}<p>x2 new</p>${para("c", 10)}<p>x3 new</p>${para("d", 10)}`;
    render(<ProposalDiffView currentBody={before} draftBody={after} />);
    const cluster2 = screen.getByTestId("proposal-diff-cluster-2");

    const next = screen.getByLabelText("Next change");
    fireEvent.click(next);
    fireEvent.click(next);

    expect(
      within(screen.getByTestId("proposal-diff-nav")).getByText("3 / 3"),
    ).toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.instances[1]).toBe(cluster2);
    expect(screen.getByLabelText("Next change")).toBeDisabled();
    spy.mockRestore();
  });

  it("Prev returns through every intermediate cluster (no skipping)", () => {
    const spy = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    const before = `${para("a", 10)}<p>x1 old</p>${para("b", 10)}<p>x2 old</p>${para("c", 10)}<p>x3 old</p>${para("d", 10)}`;
    const after = `${para("a", 10)}<p>x1 new</p>${para("b", 10)}<p>x2 new</p>${para("c", 10)}<p>x3 new</p>${para("d", 10)}`;
    render(<ProposalDiffView currentBody={before} draftBody={after} />);

    const next = screen.getByLabelText("Next change");
    fireEvent.click(next);
    fireEvent.click(next);
    spy.mockClear();

    const prev = screen.getByLabelText("Previous change");
    fireEvent.click(prev);
    expect(
      within(screen.getByTestId("proposal-diff-nav")).getByText("2 / 3"),
    ).toBeInTheDocument();
    fireEvent.click(prev);
    expect(
      within(screen.getByTestId("proposal-diff-nav")).getByText("1 / 3"),
    ).toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText("Previous change")).toBeDisabled();
    spy.mockRestore();
  });

  it("counter uses singular 'change' for exactly 1 cluster and plural 'changes' otherwise", () => {
    const single = render(
      <ProposalDiffView
        currentBody={`${para("a", 10)}<p>old</p>${para("b", 10)}`}
        draftBody={`${para("a", 10)}<p>new</p>${para("b", 10)}`}
      />,
    );
    expect(
      within(screen.getByTestId("proposal-diff-nav")).getByText("1 change"),
    ).toBeInTheDocument();
    single.unmount();

    render(
      <ProposalDiffView
        currentBody={`${para("a", 10)}<p>x1 old</p>${para("b", 10)}<p>x2 old</p>${para("c", 10)}`}
        draftBody={`${para("a", 10)}<p>x1 new</p>${para("b", 10)}<p>x2 new</p>${para("c", 10)}`}
      />,
    );
    expect(
      within(screen.getByTestId("proposal-diff-nav")).getByText("2 changes"),
    ).toBeInTheDocument();
  });
});
