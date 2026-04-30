export interface CommitDetail {
  sha: string;
  message: string;
  author: string;
  date: string;
  filesChanged: string[];
  url: string;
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
  // Owning teams for the matched code, sourced from CODEOWNERS via the API.
  // Empty/absent when the API has no ownership signal — render `—` rather than guess.
  ownerTeams?: string[];
  // Distinguishes "no CODEOWNERS file in repo" from "file exists but covers no
  // linked path" so the Owner column can render the right zero-state.
  codeownersStatus?: "covered" | "no_match" | "no_codeowners_file";
  serviceNodeId?: string;
  isAiGenerated?: boolean;
  matchId?: string | null;
  // Backend MatchStatus is the source of truth for review state — see lib/reviewState.ts.
  // Null when the page has no DocCodeMatch row yet (newly ingested, not linked).
  matchStatus?: MatchStatus | null;
  // One-line "why" string from DocFreshnessState — already shown in the side
  // panel via MatchEvidence.freshness.reason; surfaced inline on the row so
  // triagers can scan reasons without opening 50 panels.
  reason?: string | null;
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
