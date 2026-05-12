export interface CommitDetail {
  sha: string;
  message: string;
  author: string;
  date: string;
  filesChanged: string[];
  url: string;
}

// S4.1 — top-3 evidence sample sent on each dashboard list row so the row
// can render a hover preview without a second fetch.
export interface FreshnessTopEvent {
  id: string;
  commitSha: string;
  commitHeadline: string | null;
  authorLogin: string | null;
  authoredAt: string;
  repoName: string;
}

export interface FreshnessTopSignal {
  id: string;
  changeType: string;
  pointer: string;
}

export interface FreshnessTopEvidence {
  events: FreshnessTopEvent[];
  signals: FreshnessTopSignal[];
}

export interface FreshnessItem {
  id: string;
  status: "red" | "yellow" | "green" | "no_doc" | "draft";
  pageTitle: string;
  space: string;
  repo: string;
  staleDays: number;
  lastCodeChange: string;
  lastDocUpdate: string;
  confluenceUrl: string;
  commits: CommitDetail[];
  serviceNodeId?: string;
  isAiGenerated?: boolean;
  matchId?: string | null;
  // Backend MatchStatus is the source of truth for review state — see lib/reviewState.ts.
  // Null when the page has no DocCodeMatch row yet (newly ingested, not linked).
  matchStatus?: MatchStatus | null;
  // S4.2 — sourced from DocFreshnessStateTransition.transitionedAt (latest row).
  // ISO 8601 string; null when there are no transitions yet. The dashboard
  // renders "stale since" off this, NOT off lastCodeChange (which is upstream
  // metadata and lies after a re-compute that didn't change state).
  transitionedAt?: string | null;
  // S4.2 — DocCodeMatch.score on a 0-100 scale (or null when no match yet).
  // The chip on the dashboard row renders "auto-link 0.62 ⚠" by dividing /100.
  matchConfidence?: number | null;
  // S4.2 — server-built one-liner ("3 commits in widgets (2d ago)") or null
  // when there's no evidence. Frontend renders verbatim.
  triggerSummary?: string | null;
  // S4.2 — top-3 events + top-3 signals for the row's hover preview (no
  // second fetch needed).
  topEvidence?: FreshnessTopEvidence;
}

export type OnboardingStep = 1 | 2 | 3;

export interface IntegrationStatus {
  github: {
    connected: boolean;
    org?: string;
    repos?: number;
  };
  confluence: {
    connected: boolean;
    site?: string;
    spaces?: number;
  };
}

export interface IngestionProgress {
  repos: number;
  files: number;
  docs: number;
  complete: boolean;
}

// ── Match evidence ─────────────────────────────────────────────────────

export type MatchStatus =
  | "auto_linked"
  | "confirmed"
  | "needs_review"
  | "rejected"
  | "deferred"
  | "unmapped";

export type FreshnessState = "fresh" | "drifting" | "stale" | "unknown";

// Mirrors Prisma enum SignalType in antatlas-api/packages/shared/prisma/schema.prisma.
// The shared package asserts these match at compile time; this mirror is enforced
// here by the exhaustive Record<SignalType, ...> in MatchEvidencePanel.
export type SignalType =
  | "repo_name"
  | "repo_url"
  | "service_name"
  | "spec_endpoint"
  | "spec_schema"
  | "operation_id"
  | "codeowners"
  | "file_path"
  | "package_name"
  | "doc_link"
  | "manual_override"
  | "system_generated"
  | "llm_semantic_support";

export const WEAK_EVIDENCE_SIGNAL_TYPES: ReadonlySet<SignalType> = new Set<SignalType>([
  "llm_semantic_support",
]);

export function isWeakSignal(type: SignalType): boolean {
  return WEAK_EVIDENCE_SIGNAL_TYPES.has(type);
}

export interface MatchSignal {
  type: SignalType;
  source: string;
  value: string;
  weight: number;
  evidenceText?: string | null;
  evidenceLocation?: string | null;
}

export interface MatchTarget {
  kind: "repo" | "spec" | "service";
  id: string;
  name: string;
  url?: string | null;
}

export interface MatchEvidence {
  matchId: string;
  docSourceId: string;
  status: MatchStatus;
  target: MatchTarget | null;
  signals: MatchSignal[];
  freshness: {
    state: FreshnessState;
    reason: string | null;
  } | null;
}

// ── Doc update proposals ──────────────────────────────────────────────

export type DocProposalStatus = "open" | "dismissed" | "applied";

export interface ProposalCommit {
  sha: string;
  message: string;
  author: string;
  date: string;
  repoName: string;
  // True when the SHA is no longer reachable on the remote branch — typically
  // after a force-push rewrote history. The proposal snapshot still holds the
  // commit metadata as a historical record; the UI uses this flag to mark the
  // link as potentially broken rather than 404-ing the reviewer silently.
  unreachable?: boolean;
}

export interface DocUpdateProposal {
  id: string;
  orgId: string;
  matchId: string;
  docSourceId: string;
  triggeringState: "drifting" | "stale";
  status: DocProposalStatus;
  changeSummary: string | null;
  relatedCommits: ProposalCommit[] | null;
  dismissedReason: string | null;
  createdAt: string;
  updatedAt: string;
}
