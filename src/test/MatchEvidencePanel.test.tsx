import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import MatchEvidencePanel from "../components/dashboard/MatchEvidencePanel";
import type { MatchEvidence, MatchSignal, MatchTarget, SignalType } from "../data/types";

const STRONG_SIGNAL: MatchSignal = {
  type: "repo_url",
  source: "doc-body",
  value: "github.com/acme/api",
  weight: 1.0,
  evidenceText: "https://github.com/acme/api",
  evidenceLocation: "doc body, line 42",
};

const FILE_PATH_SIGNAL: MatchSignal = {
  type: "file_path",
  source: "doc-body",
  value: "src/auth/login.ts",
  weight: 0.9,
  evidenceText: "src/auth/login.ts",
  evidenceLocation: "code block",
};

const LLM_SIGNAL: MatchSignal = {
  type: "llm_semantic_support",
  source: "claude",
  value: "auth-service",
  weight: 0.5,
  evidenceText: "Doc title 'Auth flow' resembles repo 'auth-service'",
  evidenceLocation: "LLM rationale",
};

function makeEvidence(overrides: Partial<MatchEvidence> = {}): MatchEvidence {
  return {
    matchId: "match-1",
    docSourceId: "ds-1",
    status: "auto_linked",
    target: { kind: "repo", id: "repo-1", name: "acme/api", url: "https://github.com/acme/api" },
    signals: [STRONG_SIGNAL],
    freshness: { state: "fresh", reason: "Doc updated after last repo change" },
    ...overrides,
  };
}

describe("MatchEvidencePanel — auto_linked", () => {
  it("renders 'Linked because:' headline and target", () => {
    render(<MatchEvidencePanel evidence={makeEvidence()} />);
    expect(screen.getByText(/Linked because:/i)).toBeInTheDocument();
    expect(screen.getByText("acme/api")).toBeInTheDocument();
  });

  // RA-5: row→drawer parity. The row's action column already lets a reviewer
  // confirm/reject/defer an auto_linked match — the engine's auto-link is a
  // strong candidate, not a verdict, and the reviewer who opens the drawer to
  // inspect evidence must be able to act there too.
  it("shows review actions for auto_linked (parity with row)", () => {
    render(<MatchEvidencePanel evidence={makeEvidence()} onEdit={vi.fn()} />);
    expect(screen.getByTestId("review-actions")).toBeInTheDocument();
    expect(screen.getByTestId("action-approve")).toBeInTheDocument();
    expect(screen.getByTestId("action-reject")).toBeInTheDocument();
    expect(screen.getByTestId("action-defer")).toBeInTheDocument();
    expect(screen.getByTestId("action-edit")).toBeInTheDocument();
  });

  // RA-5: "Confirm link" reads honestly — the engine has already linked the
  // row, the reviewer is endorsing rather than approving a fresh candidate.
  it("primary action reads 'Confirm link' (not 'Approve link') for auto_linked", () => {
    render(<MatchEvidencePanel evidence={makeEvidence()} />);
    const approve = screen.getByTestId("action-approve");
    expect(approve).toHaveTextContent("Confirm link");
    expect(approve).not.toHaveTextContent("Approve link");
  });

  it("shows freshness state for trusted matches", () => {
    render(<MatchEvidencePanel evidence={makeEvidence()} />);
    expect(screen.getByTestId("match-freshness")).toBeInTheDocument();
    expect(screen.getByText("Fresh")).toBeInTheDocument();
  });

  it("does not surface a raw confidence/score number to the user", () => {
    const { container } = render(<MatchEvidencePanel evidence={makeEvidence()} />);
    expect(container.textContent).not.toMatch(/0\.\d+/);
    expect(container.textContent).not.toMatch(/\bscore\b/i);
  });

  it("uses qualitative strength labels (strong/medium/weak), not numbers", () => {
    render(<MatchEvidencePanel evidence={makeEvidence()} />);
    expect(screen.getByText("strong")).toBeInTheDocument();
  });
});

describe("MatchEvidencePanel — needs_review", () => {
  const needsReview = makeEvidence({ status: "needs_review", freshness: null });

  it("renders 'Needs review because:' headline", () => {
    render(<MatchEvidencePanel evidence={needsReview} />);
    expect(screen.getByText(/Needs review because:/i)).toBeInTheDocument();
  });

  it("shows all four review actions (approve/reject/defer/edit)", () => {
    render(<MatchEvidencePanel evidence={needsReview} onEdit={vi.fn()} />);
    expect(screen.getByTestId("action-approve")).toBeInTheDocument();
    expect(screen.getByTestId("action-reject")).toBeInTheDocument();
    expect(screen.getByTestId("action-defer")).toBeInTheDocument();
    expect(screen.getByTestId("action-edit")).toBeInTheDocument();
  });

  // RA-5: the verb still reads "Approve link" for needs_review — the engine
  // has only proposed a candidate, the reviewer is approving (not endorsing).
  it("primary action reads 'Approve link' for needs_review", () => {
    render(<MatchEvidencePanel evidence={needsReview} />);
    expect(screen.getByTestId("action-approve")).toHaveTextContent("Approve link");
  });

  it("hides freshness for untrusted matches and explains why", () => {
    render(<MatchEvidencePanel evidence={needsReview} />);
    expect(screen.queryByTestId("match-freshness")).not.toBeInTheDocument();
    expect(screen.getByTestId("match-freshness-hidden")).toHaveTextContent(/only after this match is approved/i);
  });
});

describe("MatchEvidencePanel — unmapped", () => {
  it("renders 'Unmapped because:' headline with no target", () => {
    const unmapped = makeEvidence({
      status: "unmapped",
      target: null,
      signals: [],
      freshness: null,
    });
    render(<MatchEvidencePanel evidence={unmapped} />);
    expect(screen.getByText(/Unmapped because:/i)).toBeInTheDocument();
    expect(screen.getByText(/No repo, spec, or service could be matched/i)).toBeInTheDocument();
  });

  it("does NOT show freshness or review actions for unmapped", () => {
    const unmapped = makeEvidence({ status: "unmapped", target: null, signals: [], freshness: null });
    render(<MatchEvidencePanel evidence={unmapped} />);
    expect(screen.queryByTestId("match-freshness")).not.toBeInTheDocument();
    expect(screen.queryByTestId("review-actions")).not.toBeInTheDocument();
  });
});

describe("MatchEvidencePanel — LLM-only support", () => {
  const llmOnly = makeEvidence({
    status: "needs_review",
    signals: [LLM_SIGNAL],
    freshness: null,
  });

  it("renders LLM signals under 'Weak semantic support', not as evidence", () => {
    render(<MatchEvidencePanel evidence={llmOnly} />);
    expect(screen.getByTestId("evidence-llm")).toBeInTheDocument();
    expect(screen.queryByTestId("evidence-strong")).not.toBeInTheDocument();
    expect(screen.getByText(/never used as proof/i)).toBeInTheDocument();
  });

  it("LLM rows are marked advisory, not given a strength label", () => {
    render(<MatchEvidencePanel evidence={llmOnly} />);
    const row = screen.getByTestId("signal-row");
    expect(row).toHaveAttribute("data-signal-type", "llm_semantic_support");
    expect(row).toHaveTextContent("advisory");
  });

  it("summary copy nudges the reviewer to verify when only LLM support exists", () => {
    render(<MatchEvidencePanel evidence={llmOnly} />);
    expect(screen.getByText(/semantic similarity alone/i)).toBeInTheDocument();
  });
});

describe("MatchEvidencePanel — separates strong vs LLM signals", () => {
  it("shows both sections when a match has both signal kinds", () => {
    const mixed = makeEvidence({
      status: "needs_review",
      signals: [STRONG_SIGNAL, FILE_PATH_SIGNAL, LLM_SIGNAL],
      freshness: null,
    });
    render(<MatchEvidencePanel evidence={mixed} />);
    expect(screen.getByTestId("evidence-strong")).toBeInTheDocument();
    expect(screen.getByTestId("evidence-llm")).toBeInTheDocument();
    const rows = screen.getAllByTestId("signal-row");
    expect(rows).toHaveLength(3);
  });
});

describe("MatchEvidencePanel — review interactions", () => {
  function setup() {
    const onApprove = vi.fn();
    const onReject = vi.fn();
    const onDefer = vi.fn();
    const onEdit = vi.fn();
    const evidence = makeEvidence({ status: "needs_review", freshness: null });
    render(
      <MatchEvidencePanel
        evidence={evidence}
        onApprove={onApprove}
        onReject={onReject}
        onDefer={onDefer}
        onEdit={onEdit}
      />,
    );
    return { onApprove, onReject, onDefer, onEdit };
  }

  it("approve calls onApprove with the match id", () => {
    const { onApprove } = setup();
    fireEvent.click(screen.getByTestId("action-approve"));
    expect(onApprove).toHaveBeenCalledWith("match-1");
  });

  it("reject calls onReject with the match id", () => {
    const { onReject } = setup();
    fireEvent.click(screen.getByTestId("action-reject"));
    expect(onReject).toHaveBeenCalledWith("match-1");
  });

  it("defer calls onDefer with the match id", () => {
    const { onDefer } = setup();
    fireEvent.click(screen.getByTestId("action-defer"));
    expect(onDefer).toHaveBeenCalledWith("match-1");
  });

  it("edit retargets to a different repo via the inline form", () => {
    const { onEdit } = setup();
    fireEvent.click(screen.getByTestId("action-edit"));
    const idInput = screen.getByTestId("edit-id") as HTMLInputElement;
    fireEvent.change(idInput, { target: { value: "repo-99" } });
    fireEvent.submit(screen.getByTestId("edit-form"));
    expect(onEdit).toHaveBeenCalledWith("match-1", { kind: "repo", id: "repo-99" });
  });

  it("exposes 'spec' as a selectable target kind (T6 — spec subsystem schema landed)", () => {
    setup();
    fireEvent.click(screen.getByTestId("action-edit"));
    const select = screen.getByTestId("edit-kind") as HTMLSelectElement;
    const values = Array.from(select.options).map((o) => o.value);
    expect(values).toEqual(["repo", "spec", "service"]);
  });

  it("MatchTarget.kind union accepts 'spec' (T6 contract — Spec FK exists)", () => {
    type Allowed = MatchTarget["kind"];
    const repo: Allowed = "repo";
    const spec: Allowed = "spec";
    const service: Allowed = "service";
    expect([repo, spec, service]).toEqual(["repo", "spec", "service"]);
  });

  it("buttons are disabled while a mutation is pending", () => {
    const evidence = makeEvidence({ status: "needs_review", freshness: null });
    render(<MatchEvidencePanel evidence={evidence} pending onEdit={vi.fn()} />);
    expect(screen.getByTestId("action-approve")).toBeDisabled();
    expect(screen.getByTestId("action-reject")).toBeDisabled();
    expect(screen.getByTestId("action-defer")).toBeDisabled();
    expect(screen.getByTestId("action-edit")).toBeDisabled();
  });
});

describe("MatchEvidencePanel — freshness gating", () => {
  it.each([
    ["needs_review"],
    ["rejected"],
    ["deferred"],
    ["unmapped"],
  ] as const)("hides freshness for %s status even if state is provided", (status) => {
    const evidence = makeEvidence({
      status,
      freshness: { state: "stale", reason: "code drifted 60 days" },
    });
    render(<MatchEvidencePanel evidence={evidence} />);
    expect(screen.queryByTestId("match-freshness")).not.toBeInTheDocument();
    expect(screen.queryByText("Stale")).not.toBeInTheDocument();
  });

  it("shows freshness for confirmed (human-approved) matches", () => {
    const evidence = makeEvidence({
      status: "confirmed",
      freshness: { state: "drifting", reason: "repo changed 12 days after doc" },
    });
    render(<MatchEvidencePanel evidence={evidence} />);
    expect(screen.getByText("Drifting")).toBeInTheDocument();
  });

  // RA-5: confirmed is human-locked terminal — no review actions, even though
  // auto_linked (the other "trusted" status) does show them. The asymmetry is
  // intentional: auto_linked is the engine's proposal, confirmed is the
  // reviewer's existing verdict.
  it("does NOT show review actions for confirmed", () => {
    const evidence = makeEvidence({ status: "confirmed" });
    render(<MatchEvidencePanel evidence={evidence} onEdit={vi.fn()} />);
    expect(screen.queryByTestId("review-actions")).not.toBeInTheDocument();
    expect(screen.queryByTestId("action-approve")).not.toBeInTheDocument();
  });
});

// B1 regression: backend Prisma enum SignalType has 12 values; if any of them
// reaches the panel without a label, summarize() throws and the row renders
// undefined. This pins the contract per backend value.
describe("MatchEvidencePanel — every backend SignalType renders without undefined", () => {
  const ALL_BACKEND_SIGNAL_TYPES: ReadonlyArray<SignalType> = [
    "repo_name",
    "repo_url",
    "service_name",
    "spec_endpoint",
    "spec_schema",
    "operation_id",
    "codeowners",
    "file_path",
    "package_name",
    "doc_link",
    "manual_override",
    "llm_semantic_support",
  ];

  it.each(ALL_BACKEND_SIGNAL_TYPES)("renders %s without undefined or crashes", (type) => {
    const sig: MatchSignal = {
      type,
      source: "test",
      value: "v",
      weight: type === "llm_semantic_support" ? 0.5 : 0.9,
      evidenceText: null,
      evidenceLocation: null,
    };
    const evidence = makeEvidence({
      status: "needs_review",
      signals: [sig],
      freshness: null,
    });
    const { container } = render(<MatchEvidencePanel evidence={evidence} />);
    const row = screen.getByTestId("signal-row");
    expect(row).toHaveAttribute("data-signal-type", type);
    expect(row.textContent ?? "").not.toMatch(/undefined/i);
    expect(container.textContent ?? "").not.toMatch(/undefined/i);
  });

  it("summarize() does not crash when the panel sees an exotic backend signal alongside file_path", () => {
    const evidence = makeEvidence({
      status: "needs_review",
      signals: [
        {
          type: "operation_id",
          source: "spec-parser",
          value: "createUser",
          weight: 0.8,
          evidenceText: "createUser",
          evidenceLocation: null,
        },
        {
          type: "file_path",
          source: "doc-body",
          value: "src/users/create.ts",
          weight: 0.9,
          evidenceText: "src/users/create.ts",
          evidenceLocation: null,
        },
      ],
      freshness: null,
    });
    const { container } = render(<MatchEvidencePanel evidence={evidence} />);
    expect(container.textContent ?? "").not.toMatch(/undefined/i);
  });
});
