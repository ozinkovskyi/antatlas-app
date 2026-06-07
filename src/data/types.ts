export interface CommitDetail {
  sha: string;
  message: string;
  author: string;
  date: string;
  filesChanged: string[];
  url: string;
  // P1.1 — server-parsed conventional-commit kind (e.g., "feat", "fix",
  // "refactor", ...). When present, the client trusts this over its own
  // regex re-parse of `message`. Optional + nullable so mock fixtures and
  // legacy rows (pre-P2.8 backfill) continue to fall through to the
  // client's regex fallback.
  commitKind?: string | null;
}

// S4.1 — top-3 evidence sample sent on each dashboard list row so the row
// can render a hover preview without a second fetch.
//
// Impact-1 — `filesChanged` + `repoFullName` added so the dashboard Impact
// column can derive `{types, fileCount}` without a second fetch. Backend
// caps filesChanged at 20 paths per event.
export interface FreshnessTopEvent {
  id: string;
  commitSha: string;
  commitHeadline: string | null;
  // P1.1 — server-parsed kind for this commit (one of the conventional-
  // commit prefixes, or null when the message didn't match). The client
  // prefers this over re-parsing the headline.
  commitKind?: string | null;
  authorLogin: string | null;
  authoredAt: string;
  repoName: string;
  repoFullName?: string;
  filesChanged?: string[];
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
  // M1 — internal ConfluencePage.id (UUID). Used by detail-panel
  // mutations like "Mark as updated" that target a specific page.
  // Always set for Confluence-sourced rows; absent only for
  // hypothetical non-Confluence rows that we don't ship yet.
  pageId?: string;
  // ATL-024 — `unknown` is rendered when the DocFreshnessState.state
  // returned by the API is "unknown" (untrusted match). Track A's
  // calendar bucket is suppressed for these rows so a `needs_review`
  // match cannot misleadingly display "Fresh".
  status: "red" | "yellow" | "green" | "no_doc" | "draft" | "unknown";
  // ATL-024 — Track-B state + reason from DocFreshnessState. `state`
  // mirrors the row used to derive the effective `status` above;
  // `stateReason` powers the Unknown row's tooltip ("Match needs
  // review — freshness not assessed.") and any future detail surface.
  state?: "fresh" | "drifting" | "stale" | "unknown" | null;
  stateReason?: string | null;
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
  // CODEOWNERS-derived team owners for this row, resolved server-side from
  // the matched repo's `.github/CODEOWNERS` (last-rule-wins, deduped, leading
  // `@` stripped). Absent when the repo has no CODEOWNERS rules or none of
  // the row's top-event files matched a rule — the Team owner column falls
  // back to the commit-author lookup.
  codeowners?: string[];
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

// F3 (E1) — extended to mirror the Prisma DocProposalStatus enum. `applying`
// covers the window between Approve click and Confluence write-back resolve;
// `superseded` is set by the drafter when a new breaking signal invalidates
// the in-flight proposal.
export type DocProposalStatus = "open" | "dismissed" | "applied" | "applying" | "superseded";

// Structured reject categories emitted by E3's dropdown. Kept here so the
// list is the single source of truth for both `useDismissProposal` callers
// and any G1 eval-rubric parsing.
export const DISMISS_CATEGORIES = [
  "wrong-scope",
  "low-confidence",
  "out-of-date",
  "other",
] as const;
export type DismissCategory = (typeof DISMISS_CATEGORIES)[number];

// F3 drafter-abstain reasons, surfaced on the proposal row to explain why
// no draft body was generated. These mirror the values the worker writes
// to `draftError` in B1. UI maps each to copy + an inline action hint.
export type DraftErrorReason =
  | "no-consent"
  | "low-confidence"
  | "evergreen"
  | "macro-bearing"
  | "oversized"
  | "budget-exhausted"
  | "invalid-output";

// F3 apply errors emitted by F1's write-back + B4's stuck reaper. Maps to
// "Retry" UX vs "Why?" UX on the row.
// T2 — `validation-failed:${status}` for 4xx client errors (malformed body
// rejected by Confluence). Status code suffix lets the UI surface the
// specific HTTP code without parsing free text.
// A2 — `target-state-blocked:${state}` when the Confluence page is in
// draft/archived/trashed. Retry without resolving upstream loops forever,
// so the UI hides the Retry button entirely for this family and disables
// Approve until the user fixes the page in Confluence.
export type ApplyErrorReason =
  | "target-deleted"
  | "version-conflict"
  | "auth-failed"
  | "rate-limited"
  | "stuck-applying-reaped"
  | `validation-failed:${number}`
  | `target-state-blocked:${"draft" | "archived" | "trashed"}`;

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
  // F3 (E1) — structured reject category (parallel to free-text dismissedReason).
  // Backend stores this directly; list view renders it on rejected rows.
  dismissedCategory: DismissCategory | null;
  // F3 — draft metadata (set by B1's drafter; null until then). `draftBody`
  // is NOT on the list response (~50KB × N rows); fetch via useProposalDetail.
  draftBodyHash: string | null;
  draftedAt: string | null;
  draftSignalIds: string[];
  draftEventIds: string[];
  draftModel: string | null;
  draftError: DraftErrorReason | null;
  // F3 — apply state (set by approve + F1's write-back).
  applyingAt: string | null;
  appliedAt: string | null;
  // A5 — Clerk user id of whoever Approved / Dismissed this proposal.
  // Both null on still-open rows; populated on flip in the API. UI renders
  // "Approved by <X>" / "Dismissed by <X>" on the row + detail view.
  appliedByClerkUserId: string | null;
  dismissedByClerkUserId: string | null;
  dismissedAt: string | null;
  // B1 — Clerk-resolved display name pair. Null when the underlying id
  // is null OR the resolver failed; UI falls back to the raw id.
  appliedBy?: { clerkUserId: string; displayName: string } | null;
  dismissedBy?: { clerkUserId: string; displayName: string } | null;
  // S2.1 — joined doc source (page title + URL) returned by the
  // proposals list endpoint. Optional because mock fixtures and legacy
  // callers don't include it.
  docSource?: { id: string; title: string; url: string | null };
  // S2.1 — joined match (status + target ids). Used by MyQueuePage so
  // each row can deeplink to the underlying freshness row.
  match?: {
    id: string;
    status: MatchStatus;
    repoId: string | null;
    specId: string | null;
    serviceId: string | null;
    // S2.6 — joined service name from the proposal list response,
    // used by the API to compute `isYours` server-side. Optional
    // because the match may have no linked service node.
    service?: { name: string } | null;
  };
  // S2.6 — true when the requesting user is Champion of the proposal's
  // matched service. Stamped by the proposals list endpoint. UI uses
  // this to surface a small "Yours" badge so Owners + Approvers can
  // tell at a glance which proposals fall to them.
  isYours?: boolean;
  confluenceDraftLink: string | null;
  applyError: ApplyErrorReason | null;
  // T2 — Confluence response body (truncated to 8KB) when the write failed
  // with a 4xx client error. Null on success and on non-4xx error paths.
  // Rendered as a collapsed <details> block below the apply-error copy so
  // reviewers can triage what Confluence rejected without re-running.
  applyErrorDetail: string | null;
  // L1 (Post-F3 sprint) — true when the drafter rewrote a macro-bearing
  // page because docSource.allowMacroStrip=true. The diff view renders a
  // warning banner above the diff so the reviewer can sanity-check that
  // dropping macros is acceptable.
  draftStrippedMacros?: boolean;
  createdAt: string;
  updatedAt: string;
}

// B1 — live target-state read from Confluence at detail-panel open.
// Used by the chip next to the Approve button to pre-gate clicks that
// would hit the A2/A2.b worker backstop. Null when the proposal isn't
// `open` (no Approve to gate), or when the upstream fetch fails.
export interface TargetMeta {
  pageStatus: "current" | "archived" | "trashed";
  version: number;
  lastEditedAt: string | null;
  hasExistingDraft: boolean;
}

// F3 (E1) — detail-view envelope returned by GET /api/v1/proposals/:id.
// `currentBody` is fetched ephemerally from Confluence at request time and
// never persisted; null + sentinel error string when fetch fails.
export interface DocUpdateProposalDetail {
  proposal: DocUpdateProposal;
  draftBody: string | null;
  currentBody: string | null;
  currentBodyError: string | null;
  // B1 — null when proposal status isn't `open`, when the provider
  // isn't confluence, when Confluence isn't connected, or when the
  // fetch failed (see `targetMetaError`).
  targetMeta: TargetMeta | null;
  targetMetaError: string | null;
}
