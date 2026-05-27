import { useEffect, useMemo, useState, useCallback, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { Check, X, Clock, ExternalLink, ChevronLeft, ChevronRight, Loader2, Sparkles, Inbox, Keyboard, Undo2, Archive, Search, ListFilter } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import type { MatchStatus, MatchTarget, SignalType } from "@/data/types";
import {
  useReviewQueue,
  useQueueSummary,
  useApproveMatch,
  useRejectMatch,
  useDeferMatch,
  useReviveMatch,
  useEditMatch,
  useUnconfirmMatch,
  useMatchEvidence,
  type ReviewQueueItem,
  type QueueSummary,
  type QueueTab,
} from "@/hooks/useMatchEvidence";
import { useToast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { useMe } from "@/hooks/useMe";
import MatchEvidencePanel from "@/components/dashboard/MatchEvidencePanel";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

// Glossary — the three concept layers and the words we use for each. Keep
// these aligned; do not introduce a fourth synonym without updating this block.
//   Tab label (UI) │ Status enum (DB) │ Verb (action) │ Past tense (toast)
//   ───────────────┼──────────────────┼───────────────┼────────────────────
//   Open           │ needs_review,    │ approve       │ Approved
//                  │ auto_linked,     │ reject        │ Rejected
//                  │ unmapped         │ defer         │ Deferred
//                  │                  │ assign        │ (uses Edit toast)
//   Trusted        │ confirmed        │ unconfirm     │ Re-opened
//   Archive        │ rejected,        │ restore       │ Restored
//                  │ deferred         │               │
// "Trusted" is the tab name for the human-locked read-only bucket; "confirmed"
// is the underlying enum value. "Approve" is the user-facing verb; "/approve"
// is the route; the resulting status is "confirmed". Don't say "Confirm" in UI
// copy — it conflicts with the enum name and the past-tense toast "Approved".
//
// Tab order matches reviewer flow: action-required first, then trusted
// (read-only audit), then archive (recoverable history). The `trusted` flag
// drives success-toned styling. Tab counts read uniformly from
// `summary.tabs.{open,trusted,archive}` (pre-aggregated by the backend).
// `archived` drives muted styling.
//
// Virtual tab → MatchStatus mapping:
//   - "open"    = needs_review + auto_linked + unmapped (action-required —
//                                            engine guess still needs human
//                                            ratification before it counts as
//                                            trusted)
//   - "trusted" = confirmed only             (human-locked, read-only audit)
//   - "archive" = rejected + deferred        (terminal but Restorable per row —
//                                            see RESTORABLE_STATUSES in the
//                                            shared package)
// Engine-level distinctions surface per-row via StatusBadge / ConfidenceChip.
type TabDef = {
  status: QueueTab;
  label: string;
  trusted?: boolean;
  archived?: boolean;
  count: (s: QueueSummary) => number;
  // Optional landing override. When set, clicking the tab navigates here
  // instead of `status`. activeTabFor() still maps the landing back to this
  // tab's `status` for active-state highlighting and sub-filter selection.
  // Used by Archive to default reviewers into the Deferred chip (the more
  // recoverable side of the archive) without removing the aggregated
  // rejected+deferred view — which remains reachable by toggling the active
  // chip off (P2.3).
  target?: QueueTab;
};

const STATUS_TABS: ReadonlyArray<TabDef> = [
  { status: "open", label: "Open", count: (s) => s.tabs?.open ?? 0 },
  {
    status: "trusted",
    label: "Trusted",
    trusted: true,
    count: (s) => s.tabs?.trusted ?? 0,
  },
  {
    status: "archive",
    label: "Archive",
    archived: true,
    count: (s) => s.tabs?.archive ?? 0,
    target: "deferred",
  },
];

// All status values the URL may carry. Includes the three virtual tabs plus
// the raw enum values used as sub-filter chips inside Open / Archive.
const VALID_STATUS_PARAMS: ReadonlySet<QueueTab> = new Set<QueueTab>([
  "open",
  "trusted",
  "needs_review",
  "auto_linked",
  "unmapped",
  "confirmed",
  "archive",
  "rejected",
  "deferred",
]);

// needs_review / auto_linked / unmapped are now first-class URL states (Open
// sub-filter chips), so the URL preserves chip selection across reloads and
// shareable links. parseStatusParam only falls back to "open" for entirely
// unknown values. activeTabFor maps them back to the Open tab for highlight.
function parseStatusParam(raw: string | null): QueueTab {
  if (raw && VALID_STATUS_PARAMS.has(raw as QueueTab)) return raw as QueueTab;
  return "open";
}

// needs_review / auto_linked / unmapped URLs land on Open with the matching
// chip selected. confirmed → Trusted. rejected / deferred → Archive.
function activeTabFor(status: QueueTab): QueueTab {
  if (status === "needs_review" || status === "auto_linked" || status === "unmapped") return "open";
  if (status === "confirmed") return "trusted";
  if (status === "rejected" || status === "deferred") return "archive";
  return status;
}

// Sub-filter chips drill into one underlying status. Clicking an inactive chip
// selects it; clicking the active chip clears back to the parent virtual tab.
// No "All" sentinel — the parent tab itself fills that role (mirrors Freshness).
// Trusted has no sub-filter (single status: confirmed). Open splits into the
// three action-required statuses; Archive into Rejected | Deferred.
const OPEN_FILTERS: ReadonlyArray<{ value: QueueTab; label: string }> = [
  { value: "needs_review", label: "Needs review" },
  { value: "auto_linked", label: "Auto-linked" },
  { value: "unmapped", label: "Unmapped" },
];

const ARCHIVE_FILTERS: ReadonlyArray<{ value: QueueTab; label: string }> = [
  { value: "rejected", label: "Rejected" },
  { value: "deferred", label: "Deferred" },
];

const SIGNAL_LABEL: Partial<Record<SignalType, string>> = {
  repo_name: "repo name",
  repo_url: "GitHub URL",
  service_name: "service name",
  spec_endpoint: "spec endpoint",
  spec_schema: "spec schema",
  operation_id: "operation id",
  codeowners: "CODEOWNERS",
  file_path: "file path",
  package_name: "package",
  doc_link: "doc link",
  manual_override: "manual",
  system_generated: "system",
  llm_semantic_support: "LLM guess",
};

const REJECT_REASON_PRESETS = ["Wrong target", "Doc is unrelated", "Outdated link"];

// Anchored to engine thresholds in match_decision_engine.ts so the chip never
// claims "Strong" for a score the backend wouldn't auto-link.
const SCORE_TIER_AUTO_LINKED = 70;
const SCORE_TIER_NEEDS_REVIEW = 40;

// Confidence is Weak when the engine's score sits below the needs_review
// threshold. A reviewer should never one-click approve a weak guess — the
// row's primary action becomes Assign, forcing them to pick a target
// deliberately. Null score (no signals scored yet) is treated as Weak for the
// same reason: no positive evidence to ratify.
function isWeakConfidence(score: number | null): boolean {
  if (score == null) return true;
  return Math.round(score) < SCORE_TIER_NEEDS_REVIEW;
}

const PAGE_SIZE = 50;

// Map known backend error codes to user copy. Anything else falls through to a
// generic message rather than leaking raw Prisma/internal text to the reviewer.
const ERROR_MESSAGE_MAP: Record<string, string> = {
  unauthorized: "You don't have permission to act on this match.",
  not_found: "This match no longer exists — it may have been resolved.",
  conflict: "Someone else updated this match. Refresh the queue and try again.",
  bad_request: "The request was invalid. Please try again.",
};

function formatError(err: unknown, fallback: string): string {
  const message = (err as { message?: string })?.message;
  if (!message) return fallback;
  const lower = message.toLowerCase();
  for (const [code, copy] of Object.entries(ERROR_MESSAGE_MAP)) {
    if (lower === code || lower.includes(code)) return copy;
  }
  return fallback;
}

function isLLMOnly(item: ReviewQueueItem): boolean {
  return item.topSignalType === "llm_semantic_support" && item.signalCount === 1;
}

// Per-row status badge. The Open tab aggregates needs_review + unmapped, so
// reviewers need to tell which is which without opening the drawer. Colors mirror
// the engine's trust gradient: green = trusted, yellow = uncertain, red = orphan,
// muted = terminal/snoozed.
const STATUS_BADGE: Record<MatchStatus, { label: string; cls: string; title: string }> = {
  auto_linked: {
    label: "Auto-linked",
    cls: "text-success bg-success/10",
    title: "Engine linked this with high confidence (score ≥ 70).",
  },
  confirmed: {
    label: "Confirmed",
    cls: "text-success bg-success/15",
    title: "A reviewer approved this link.",
  },
  needs_review: {
    label: "Needs review",
    cls: "text-warning-foreground bg-warning/10",
    title: "Engine has a candidate but score is in the 40–70 gray band, conflicted, or LLM-only.",
  },
  unmapped: {
    label: "Unmapped",
    cls: "text-destructive bg-destructive/10",
    title: "Engine couldn't find a strong-enough target (score < 40 or no signals).",
  },
  rejected: {
    label: "Rejected",
    cls: "text-muted-foreground bg-surface-subtle",
    title: "A reviewer rejected this link.",
  },
  deferred: {
    label: "Deferred",
    cls: "text-muted-foreground bg-surface-subtle",
    title: "A reviewer snoozed this match.",
  },
};

// Per-row action posture. confirmed is the only status that renders no
// affordance — every other status has at least one button:
//   needs_review / auto_linked → Approve|Confirm + Reject + Defer
//   unmapped                   → Assign + Reject + Defer (P2 — orphan dismiss)
//   rejected / deferred        → Restore (Archive recovery)
//   confirmed                  → empty `—` cell with tooltip
// Mirrors REVIEWABLE_STATUSES + RESTORABLE_STATUSES in matchReview.ts.

function StatusBadge({ status }: { status: MatchStatus }) {
  const meta = STATUS_BADGE[status];
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          data-testid="status-badge"
          data-status={status}
          className={`rounded px-1.5 py-0.5 text-2xs font-medium ${meta.cls}`}
        >
          {meta.label}
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">{meta.title}</TooltipContent>
    </Tooltip>
  );
}

function ConfidenceChip({ score }: { score: number | null }) {
  if (score == null) {
    return (
      <span className="rounded px-1.5 py-0.5 text-2xs font-medium text-muted-foreground bg-surface-subtle">
        —
      </span>
    );
  }
  const rounded = Math.round(score);
  let label: string;
  let cls: string;
  if (rounded >= SCORE_TIER_AUTO_LINKED) {
    label = "Strong";
    cls = "text-success bg-success/10";
  } else if (rounded >= SCORE_TIER_NEEDS_REVIEW) {
    label = "Borderline";
    cls = "text-warning-foreground bg-warning/10";
  } else {
    label = "Weak";
    cls = "text-destructive bg-destructive/10";
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          data-testid="confidence-chip"
          data-confidence-tier={label.toLowerCase()}
          className={`rounded px-1.5 py-0.5 text-2xs font-medium tabular-nums ${cls}`}
        >
          {label}
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">Score: {rounded}</TooltipContent>
    </Tooltip>
  );
}

// Row-level triage actions, branched by status (see ACTIONABLE_STATUSES note
// above). Visual hierarchy: the primary action (Approve / Confirm / Assign /
// Restore) keeps its label and a tinted background; secondary actions are
// icon-only ghost buttons with tooltips — they're rarer paths and shouldn't
// compete for attention.
//
// Default opacity 70% on idle rows; bumps to 100% on row hover or keyboard
// focus so the column reads quietly when scanning a long queue but stays
// fully visible when you're acting on a row. Returns the empty `—` cell only
// for confirmed (the single non-actionable status).
//
// `pending` is per-row (RA-3): only the row whose mutation is in flight
// disables and shows a spinner. Other rows stay clickable so the reviewer
// can keep triaging while one request is on the wire. Single-slot — only
// one mutation in flight at a time, matching the reviewer's mental model.
function RowActions({
  item,
  focused,
  pending,
  isViewer,
  onApprove,
  onReject,
  onDefer,
  onAssign,
  onRestore,
}: {
  item: ReviewQueueItem;
  focused: boolean;
  pending: boolean;
  isViewer: boolean;
  onApprove: (item: ReviewQueueItem) => void;
  onReject: (item: ReviewQueueItem) => void;
  onDefer: (item: ReviewQueueItem) => void;
  onAssign: (item: ReviewQueueItem) => void;
  onRestore: (item: ReviewQueueItem) => void;
}) {
  // Viewers see no write controls (parity with the confirmed-row "—" cell).
  // Backend re-enforces via requireRole on matches.ts; this is UX polish so
  // the action column collapses instead of showing buttons that 403 on click.
  if (isViewer) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            data-testid={`row-actions-viewer-${item.matchId}`}
            className="text-muted-foreground/40 text-2xs"
          >
            —
          </span>
        </TooltipTrigger>
        <TooltipContent side="top">
          Read-only — Approver role required to act on matches.
        </TooltipContent>
      </Tooltip>
    );
  }

  if (item.status === "confirmed") {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            data-testid={`row-actions-empty-${item.matchId}`}
            className="text-muted-foreground/40 text-2xs"
          >
            —
          </span>
        </TooltipTrigger>
        <TooltipContent side="top">
          Already confirmed by a reviewer.
        </TooltipContent>
      </Tooltip>
    );
  }

  const containerCls = `flex items-center justify-end gap-0.5 transition-opacity ${
    focused ? "opacity-100" : "opacity-70 group-hover:opacity-100"
  }`;

  if (item.status === "rejected" || item.status === "deferred") {
    return (
      <div className={containerCls}>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              data-testid={`restore-${item.matchId}`}
              onClick={(e) => { e.stopPropagation(); onRestore(item); }}
              disabled={pending}
              className="inline-flex items-center gap-1 rounded-md bg-accent/10 px-2.5 py-1 text-2xs font-semibold text-accent hover:bg-accent/20 transition-colors disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              {pending ? (
                <Loader2 data-testid={`restore-pending-${item.matchId}`} className="h-3 w-3 animate-spin" />
              ) : (
                <Undo2 className="h-3 w-3" />
              )}
              Restore
            </button>
          </TooltipTrigger>
          <TooltipContent side="top">
            Restore match to review queue (u)
          </TooltipContent>
        </Tooltip>
      </div>
    );
  }

  // needs_review | auto_linked | unmapped — all share Reject + Defer in the
  // tail. The primary differs: Approve / Confirm / Assign respectively.
  // Weak confidence (engine score below the needs_review tier or null)
  // demotes the primary from Approve → Assign even for needs_review /
  // auto_linked, so a reviewer can't rubber-stamp a guess the engine itself
  // isn't sure about.
  const forceAssign = item.status === "unmapped" || isWeakConfidence(item.score);
  return (
    <div className={containerCls}>
      {forceAssign ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              data-testid={`assign-${item.matchId}`}
              onClick={(e) => { e.stopPropagation(); onAssign(item); }}
              disabled={pending}
              className="inline-flex items-center gap-1 rounded-md bg-accent/10 px-2.5 py-1 text-2xs font-semibold text-accent hover:bg-accent/20 transition-colors disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              {pending ? (
                <Loader2 data-testid={`assign-pending-${item.matchId}`} className="h-3 w-3 animate-spin" />
              ) : (
                <Sparkles className="h-3 w-3" />
              )}
              Assign
            </button>
          </TooltipTrigger>
          <TooltipContent side="top">
            {item.status === "unmapped"
              ? "Assign a target (opens drawer)"
              : "Weak confidence — assign a target instead of approving"}
          </TooltipContent>
        </Tooltip>
      ) : (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              data-testid={`approve-${item.matchId}`}
              onClick={(e) => { e.stopPropagation(); onApprove(item); }}
              disabled={pending}
              className="inline-flex items-center gap-1 rounded-md bg-success/10 px-2.5 py-1 text-2xs font-semibold text-success hover:bg-success/20 transition-colors disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/40"
            >
              {pending ? (
                <Loader2 data-testid={`approve-pending-${item.matchId}`} className="h-3 w-3 animate-spin" />
              ) : (
                <Check className="h-3 w-3" />
              )}
              Approve
            </button>
          </TooltipTrigger>
          <TooltipContent side="top">
            Approve match (a)
          </TooltipContent>
        </Tooltip>
      )}
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            data-testid={`reject-${item.matchId}`}
            onClick={(e) => { e.stopPropagation(); onReject(item); }}
            disabled={pending}
            aria-label="Reject match (r)"
            className="inline-flex items-center justify-center rounded-md p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive/30"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top">
          Reject match (r)
        </TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            data-testid={`defer-${item.matchId}`}
            onClick={(e) => { e.stopPropagation(); onDefer(item); }}
            disabled={pending}
            aria-label="Defer match (d)"
            className="inline-flex items-center justify-center rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
          >
            <Clock className="h-3.5 w-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top">
          Defer match (d)
        </TooltipContent>
      </Tooltip>
    </div>
  );
}

export default function ReviewQueuePage() {
  // Tab state lives in the URL so deep-links from the Freshness "needs review"
  // badge land on the right tab and the browser back button replays navigation.
  // Junk values fall back to "open" rather than crashing the page.
  const [searchParams, setSearchParams] = useSearchParams();
  const status = parseStatusParam(searchParams.get("status"));
  // q is also URL-driven so a search can be deep-linked / shared. It survives
  // tab switches (cross-tab reuse) — see handleStatusChange.
  const q = searchParams.get("q") ?? "";
  // P3 — Coverage gaps deeplink lands here with `?spaceId=…` to scope
  // the queue to the unmapped pages of one space.
  const spaceId = searchParams.get("spaceId") ?? "";
  // Repo diagnostics deeplink lands here with `?repoId=…` to scope the
  // queue to matches whose target is one repository.
  const repoId = searchParams.get("repoId") ?? "";
  const { data: me } = useMe();
  const isViewer = me?.membership?.role === "Viewer";
  const [page, setPage] = useState(1);
  const [selectedItem, setSelectedItem] = useState<ReviewQueueItem | null>(null);
  const [rejectingItem, setRejectingItem] = useState<ReviewQueueItem | null>(null);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [helpOpen, setHelpOpen] = useState(false);
  // searchInput is the live controlled value; q is the debounced version
  // synced to the URL and used by the fetch. Keeps typing snappy without
  // refetching on every keystroke.
  const [searchInput, setSearchInput] = useState(q);
  const [searchFocused, setSearchFocused] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const { data, isLoading, isError, error } = useReviewQueue({ status, q, spaceId, repoId, page, pageSize: PAGE_SIZE });
  const approve = useApproveMatch();
  const reject = useRejectMatch();
  const defer = useDeferMatch();
  const revive = useReviveMatch();
  const edit = useEditMatch();
  const unconfirm = useUnconfirmMatch();
  const { toast } = useToast();

  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const hasMore = data?.hasMore ?? false;
  const showingFrom = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const showingTo = Math.min(page * PAGE_SIZE, total);

  // RA-3: per-row pending state. Holds the matchId of the row whose mutation
  // is currently in flight, or null when idle. Single-slot — only one decision
  // can be in flight at a time, matching the reviewer's mental model. Other
  // rows stay clickable; only the row being acted on disables and shows a
  // spinner. Functional updates in onSettled guard against the late-callback
  // case where mutation A settles after the user kicked off mutation B on a
  // different row.
  const [pendingMatchId, setPendingMatchId] = useState<string | null>(null);

  // Clamp focused index when items shrink (e.g., after approve removes the row).
  useEffect(() => {
    if (focusedIndex >= items.length && items.length > 0) {
      setFocusedIndex(items.length - 1);
    }
  }, [items.length, focusedIndex]);

  // RB-5: After an optimistic removal empties the current page, step back so
  // the reviewer doesn't land on a dead page with just a Prev button. Page 1
  // falls through to the inbox-zero / no-results UI which is the right empty
  // state — only pages > 1 are degenerate.
  useEffect(() => {
    if (!isLoading && items.length === 0 && page > 1) {
      setPage((p) => Math.max(1, p - 1));
      setFocusedIndex(0);
    }
  }, [isLoading, items.length, page]);

  // Sync local input when the URL q changes externally (back button, deep
  // link). Local edits are debounced down into the URL by the next effect.
  useEffect(() => {
    setSearchInput(q);
  }, [q]);

  // Debounce the controlled input → URL. 300ms matches what users perceive as
  // "instant" while keeping the server query rate sane on long words.
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === q) return;
    const handle = setTimeout(() => {
      const next = new URLSearchParams(searchParams);
      if (trimmed) next.set("q", trimmed);
      else next.delete("q");
      setSearchParams(next, { replace: true });
      setPage(1);
      setFocusedIndex(0);
    }, 300);
    return () => clearTimeout(handle);
  }, [searchInput, q, searchParams, setSearchParams]);

  const handleStatusChange = (next: QueueTab) => {
    if (next === status) return;
    // Preserve q + spaceId across tab switches so a reviewer arriving
    // from a Coverage-gaps deeplink can sweep one space (or one search
    // query) through Open → Trusted → Archive without losing scope.
    // The Clear-filter button on the banner is the explicit escape
    // hatch when the reviewer is done with the space-scoped session.
    const params = new URLSearchParams();
    params.set("status", next);
    if (q) params.set("q", q);
    if (spaceId) params.set("spaceId", spaceId);
    if (repoId) params.set("repoId", repoId);
    setSearchParams(params);
    setPage(1);
    setFocusedIndex(0);
  };

  const handleSearchClear = () => {
    setSearchInput("");
    const next = new URLSearchParams(searchParams);
    next.delete("q");
    setSearchParams(next, { replace: true });
    setPage(1);
    setFocusedIndex(0);
  };

  // RB-2: opts.onSuccess lets the caller (drawer) tack a side effect onto the
  // existing toast/pending pipeline — the drawer passes setSelectedItem(null) so
  // the panel auto-dismisses on success but stays open on error so the reviewer
  // can retry or re-read evidence. Row clicks pass no opts and behave exactly
  // as before. Same shape on handleDefer / handleEdit.
  const handleApprove = useCallback(
    (item: ReviewQueueItem, opts?: { onSuccess?: () => void }) => {
      setPendingMatchId(item.matchId);
      approve.mutate(
        { matchId: item.matchId },
        {
          // No row-level Undo on Approve by design. confirmed is HUMAN_LOCKED
          // (see REVIEWABLE_STATUSES in matchReview.ts) — the deliberate path
          // back is the drawer's "Re-open for review" CTA (P2.2 unconfirm).
          // A toast Undo here would either short-circuit that thoughtful path
          // or 409 against the gate; both feel worse than honest absence.
          onSuccess: () => {
            toast({
              title: "Approved",
              description: item.docSource.title,
            });
            opts?.onSuccess?.();
          },
          onError: (err: unknown) =>
            toast({
              title: "Approve failed",
              description: formatError(err, "Could not approve this match."),
              variant: "destructive",
            }),
          onSettled: () =>
            setPendingMatchId((prev) => (prev === item.matchId ? null : prev)),
        },
      );
    },
    [approve, toast],
  );

  const handleReject = useCallback((item: ReviewQueueItem) => {
    setRejectingItem(item);
  }, []);

  const submitReject = useCallback(
    (item: ReviewQueueItem, reason: string) => {
      setPendingMatchId(item.matchId);
      reject.mutate(
        { matchId: item.matchId, reason },
        {
          // RB-1: no Undo. rejected is HUMAN_LOCKED — same dishonesty story as
          // Approve. The reason dialog already serves as a confirmation step.
          onSuccess: () =>
            toast({
              title: "Rejected",
              description: item.docSource.title,
            }),
          onError: (err: unknown) =>
            toast({
              title: "Reject failed",
              description: formatError(err, "Could not reject this match."),
              variant: "destructive",
            }),
          onSettled: () =>
            setPendingMatchId((prev) => (prev === item.matchId ? null : prev)),
        },
      );
    },
    [reject, toast],
  );

  const handleDefer = useCallback(
    (item: ReviewQueueItem, opts?: { onSuccess?: () => void }) => {
      setPendingMatchId(item.matchId);
      defer.mutate(
        { matchId: item.matchId },
        {
          onSuccess: () => {
            toast({
              title: "Deferred",
              description: item.docSource.title,
              // RA-2: Undo flips deferred → needs_review via reviveMatch. The
              // server-side gate ensures this only succeeds while the match is
              // still deferred — if the user already revived it elsewhere, the
              // mutation 409s and onError surfaces the stale-undo toast.
              action: (
                <ToastAction
                  altText="Undo defer"
                  data-testid="toast-undo-defer"
                  onClick={() =>
                    revive.mutate(
                      { matchId: item.matchId, reason: "undo" },
                      {
                        onError: (err: unknown) =>
                          toast({
                            title: "Undo failed",
                            description: formatError(err, "Match is no longer deferred."),
                            variant: "destructive",
                          }),
                      },
                    )
                  }
                >
                  <Undo2 className="h-3 w-3 mr-1 inline" /> Undo
                </ToastAction>
              ),
            });
            opts?.onSuccess?.();
          },
          onError: (err: unknown) =>
            toast({
              title: "Defer failed",
              description: formatError(err, "Could not defer this match."),
              variant: "destructive",
            }),
          onSettled: () =>
            setPendingMatchId((prev) => (prev === item.matchId ? null : prev)),
        },
      );
    },
    [defer, revive, toast],
  );

  // Assign opens the drawer pre-focused on the retarget UI (the existing
  // MatchEvidencePanel already exposes the target picker). Unmapped rows
  // have no target by definition; this is the entry point for fixing that
  // without forcing a status transition first.
  const handleAssign = useCallback(
    (item: ReviewQueueItem) => {
      setSelectedItem(item);
    },
    [],
  );

  // Restore a rejected or deferred match back into the review queue. Powers
  // the per-row Restore button on the Archive tab (rejected/deferred → revive).
  // The keyboard-focused row also responds to `u`.
  const handleRestore = useCallback(
    (item: ReviewQueueItem) => {
      setPendingMatchId(item.matchId);
      revive.mutate(
        { matchId: item.matchId, reason: "restore" },
        {
          onSuccess: () =>
            toast({
              title: "Restored",
              description: item.docSource.title,
            }),
          onError: (err: unknown) =>
            toast({
              title: "Restore failed",
              description: formatError(err, "Could not restore this match."),
              variant: "destructive",
            }),
          onSettled: () =>
            setPendingMatchId((prev) => (prev === item.matchId ? null : prev)),
        },
      );
    },
    [revive, toast],
  );

  // Unconfirm a confirmed match — drawer-only "Re-open for review". confirmed
  // is otherwise HUMAN_LOCKED, so this is a deliberate, opt-in revoke. Drawer
  // closes on success and the queue refetches; on error the drawer stays open
  // so the reviewer can re-read the audit context.
  const handleUnconfirm = useCallback(
    (item: ReviewQueueItem, opts?: { onSuccess?: () => void }) => {
      setPendingMatchId(item.matchId);
      unconfirm.mutate(
        { matchId: item.matchId, reason: "unconfirm" },
        {
          onSuccess: () => {
            toast({
              title: "Re-opened for review",
              description: item.docSource.title,
            });
            opts?.onSuccess?.();
          },
          onError: (err: unknown) =>
            toast({
              title: "Re-open failed",
              description: formatError(err, "Could not re-open this match."),
              variant: "destructive",
            }),
          onSettled: () =>
            setPendingMatchId((prev) => (prev === item.matchId ? null : prev)),
        },
      );
    },
    [unconfirm, toast],
  );

  const handleEdit = useCallback(
    (
      item: ReviewQueueItem,
      target: Pick<MatchTarget, "kind" | "id">,
      opts?: { onSuccess?: () => void },
    ) => {
      setPendingMatchId(item.matchId);
      edit.mutate(
        { matchId: item.matchId, target, reason: "edit" },
        {
          onSuccess: () => {
            toast({
              title: "Edited",
              description: item.docSource.title,
            });
            opts?.onSuccess?.();
          },
          onError: (err: unknown) =>
            toast({
              title: "Edit failed",
              description: formatError(err, "Could not update this match."),
              variant: "destructive",
            }),
          onSettled: () =>
            setPendingMatchId((prev) => (prev === item.matchId ? null : prev)),
        },
      );
    },
    [edit, toast],
  );

  // Keyboard shortcuts. Disabled when a modal/drawer is open so typing into a
  // textarea inside the reject dialog doesn't fire row actions.
  useEffect(() => {
    if (selectedItem || rejectingItem || helpOpen) return;
    const handler = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof HTMLElement) {
        const tag = e.target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA") return;
      }
      if (items.length === 0 && e.key !== "?" && e.key !== "/") return;
      // Viewers keep navigation (j/k/Enter/?/Slash) but cannot trigger writes.
      // Mirrors RowActions hiding the buttons + backend requireRole on matches.ts.
      if (isViewer && (e.key === "a" || e.key === "r" || e.key === "d" || e.key === "u")) {
        return;
      }
      switch (e.key) {
        case "j":
        case "ArrowDown":
          e.preventDefault();
          setFocusedIndex((i) => Math.min(items.length - 1, i + 1));
          break;
        case "k":
        case "ArrowUp":
          e.preventDefault();
          setFocusedIndex((i) => Math.max(0, i - 1));
          break;
        case "Enter": {
          const item = items[focusedIndex];
          if (item) { e.preventDefault(); setSelectedItem(item); }
          break;
        }
        case "a": {
          const item = items[focusedIndex];
          // Skip if this row already has a mutation in flight (RA-3) — both
          // the buttons and the shortcut must agree on "one decision per row
          // at a time" so a panicked double-tap doesn't send two requests.
          // The shortcut tracks the row's primary action: Assign for unmapped
          // OR weak-confidence rows (the engine's guess isn't trustworthy
          // enough for one-key approval); Approve for everything else with a
          // reviewable status.
          if (item && pendingMatchId !== item.matchId) {
            if (
              item.status === "unmapped" ||
              ((item.status === "needs_review" || item.status === "auto_linked") &&
                isWeakConfidence(item.score))
            ) {
              e.preventDefault();
              handleAssign(item);
            } else if (item.status === "needs_review" || item.status === "auto_linked") {
              e.preventDefault();
              handleApprove(item);
            }
          }
          break;
        }
        case "r": {
          const item = items[focusedIndex];
          // Reject is valid on the three reviewable statuses — needs_review,
          // auto_linked, unmapped (P2 — orphan dismiss).
          if (
            item &&
            pendingMatchId !== item.matchId &&
            (item.status === "needs_review" ||
              item.status === "auto_linked" ||
              item.status === "unmapped")
          ) {
            e.preventDefault();
            handleReject(item);
          }
          break;
        }
        case "d": {
          const item = items[focusedIndex];
          if (
            item &&
            pendingMatchId !== item.matchId &&
            (item.status === "needs_review" ||
              item.status === "auto_linked" ||
              item.status === "unmapped")
          ) {
            e.preventDefault();
            handleDefer(item);
          }
          break;
        }
        case "u": {
          const item = items[focusedIndex];
          // Restore: only meaningful on Archive rows. `u` is mnemonic for
          // "undo" / "un-archive" and matches the toast Undo affordance.
          if (
            item &&
            pendingMatchId !== item.matchId &&
            (item.status === "rejected" || item.status === "deferred")
          ) {
            e.preventDefault();
            handleRestore(item);
          }
          break;
        }
        case "?":
          e.preventDefault();
          setHelpOpen(true);
          break;
        case "/":
          e.preventDefault();
          searchInputRef.current?.focus();
          break;
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [items, focusedIndex, selectedItem, rejectingItem, helpOpen, pendingMatchId, isViewer, handleApprove, handleReject, handleDefer, handleAssign, handleRestore]);

  const activeTab = activeTabFor(status);
  const tabs = useMemo(
    () => STATUS_TABS.map((tab) => ({ ...tab, active: tab.status === activeTab })),
    [activeTab],
  );

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-base font-bold text-foreground tracking-tight">Review queue</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Triage open matches the engine couldn't decide, and audit trusted and archived ones.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setHelpOpen(true)}
          data-testid="keyboard-help-button"
          className="inline-flex items-center gap-1.5 rounded border border-border px-2 py-1 text-2xs font-medium text-muted-foreground hover:bg-muted transition-colors"
        >
          <Keyboard className="h-3 w-3" /> Shortcuts
        </button>
      </div>

      <QueueTabBar tabs={tabs} onSelect={handleStatusChange} />

      {/* Coverage gaps deeplink banner. When a `?spaceId=` is present
          the queue is scoped to one Confluence space — show a small
          contextual chip + Clear so the user understands why the
          result set is narrow and can widen it without manual URL
          editing. */}
      {spaceId && (
        <div
          data-testid="review-space-filter-banner"
          className="flex items-center gap-2 rounded-md border border-accent/30 bg-accent/5 px-3 py-2 text-2xs text-foreground"
        >
          <Inbox className="h-3 w-3 text-accent" />
          <span className="text-muted-foreground">
            Filtered to one Confluence space (from Coverage gaps).
          </span>
          <button
            type="button"
            data-testid="review-space-filter-clear"
            onClick={() => {
              const next = new URLSearchParams(searchParams);
              next.delete("spaceId");
              setSearchParams(next, { replace: true });
            }}
            className="ml-auto text-2xs text-accent hover:underline"
          >
            Clear filter
          </button>
        </div>
      )}

      {repoId && (
        <div
          data-testid="review-repo-filter-banner"
          className="flex items-center gap-2 rounded-md border border-accent/30 bg-accent/5 px-3 py-2 text-2xs text-foreground"
        >
          <Inbox className="h-3 w-3 text-accent" />
          <span className="text-muted-foreground">
            Filtered to one repository (from Repo diagnostics).
          </span>
          <button
            type="button"
            data-testid="review-repo-filter-clear"
            onClick={() => {
              const next = new URLSearchParams(searchParams);
              next.delete("repoId");
              setSearchParams(next, { replace: true });
            }}
            className="ml-auto text-2xs text-accent hover:underline"
          >
            Clear filter
          </button>
        </div>
      )}

      <div className="rounded-md border border-border bg-card overflow-hidden">
        {/* Toolbar — Search lives inside the table card, mirroring FreshnessTable. */}
        <div
          data-testid="review-search-toolbar"
          className="flex items-center gap-2 border-b border-border px-3 py-2"
        >
          <Search className="h-3.5 w-3.5 text-muted-foreground/50 shrink-0" />
          <input
            ref={searchInputRef}
            data-testid="review-search-input"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            placeholder="Search docs, repos, specs, services…"
            className="flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground/40 focus:outline-none min-w-[120px]"
          />
          {searchInput ? (
            <button
              type="button"
              data-testid="review-search-clear"
              onClick={handleSearchClear}
              className="text-2xs text-muted-foreground hover:text-foreground transition-colors"
            >
              Clear
            </button>
          ) : !searchFocused ? (
            <kbd className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 text-2xs font-mono text-muted-foreground/40 leading-none">
              /
            </kbd>
          ) : null}
        </div>

        {/* Filter bar — Open splits into Needs review | Auto-linked | Unmapped;
            Archive into Rejected | Deferred. Trusted is a single status
            (confirmed) so it has no sub-filter. Same shape as FreshnessTable's
            filter row: bg-surface-subtle/30 strip, ListFilter icon,
            accent-toned active chips. */}
        {activeTab === "open" && (
          <SubFilter
            testIdPrefix="open-filter"
            containerTestId="open-subfilter"
            chips={OPEN_FILTERS}
            parentTab="open"
            activeStatus={status}
            onSelect={handleStatusChange}
          />
        )}
        {activeTab === "archive" && (
          <SubFilter
            testIdPrefix="archive-filter"
            containerTestId="archive-subfilter"
            chips={ARCHIVE_FILTERS}
            parentTab="archive"
            activeStatus={status}
            onSelect={handleStatusChange}
          />
        )}

        {isLoading ? (
          <div className="flex items-center justify-center py-16 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin mr-2" /> Loading queue…
          </div>
        ) : isError ? (
          <div className="border-b border-destructive/30 bg-destructive/5 px-4 py-3 text-xs text-destructive">
            Failed to load queue: {formatError(error, "Something went wrong.")}
          </div>
        ) : items.length === 0 ? (
          q ? (
            <div
              data-testid="search-no-results"
              className="px-4 py-8 text-center text-xs text-muted-foreground"
            >
              No matches for <span className="font-medium text-foreground">"{q}"</span>.{" "}
              <button
                type="button"
                onClick={handleSearchClear}
                className="ml-1 underline hover:text-foreground transition-colors"
              >
                Clear search
              </button>
            </div>
          ) : status === "open" ? (
            <div data-testid="inbox-zero" className="bg-success/5 px-4 py-10 text-center">
              <div className="mx-auto mb-2 inline-flex h-8 w-8 items-center justify-center rounded-full bg-success/10">
                <Inbox className="h-4 w-4 text-success" />
              </div>
              <p className="text-xs font-semibold text-foreground">Inbox zero.</p>
              <p className="mt-1 text-2xs text-muted-foreground">
                The system has no matches awaiting your judgment.
              </p>
            </div>
          ) : activeTab === "open" ? (
            <div
              data-testid="open-filter-empty"
              className="bg-surface-subtle px-4 py-8 text-center text-xs text-muted-foreground"
            >
              No matches in this filter. Clear the chip to see all Open rows.
            </div>
          ) : status === "trusted" ? (
            <div className="bg-surface-subtle px-4 py-8 text-center text-xs text-muted-foreground">
              No trusted matches yet.
            </div>
          ) : status === "archive" ? (
            <div className="bg-surface-subtle px-4 py-8 text-center text-xs text-muted-foreground">
              No archived decisions yet.
            </div>
          ) : (
            <div className="bg-surface-subtle px-4 py-8 text-center text-xs text-muted-foreground">
              No matches with status <span className="font-medium text-foreground">{status}</span>.
            </div>
          )
        ) : (
          <table className="w-full text-xs">
            <thead className="bg-surface-subtle text-2xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Doc</th>
                <th className="px-3 py-2 text-left font-medium">Status</th>
                <th className="px-3 py-2 text-left font-medium">Target</th>
                <th className="px-3 py-2 text-left font-medium">Top signal</th>
                <th className="px-3 py-2 text-left font-medium">Confidence</th>
                <th className="px-3 py-2 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item, idx) => {
                const llmOnly = isLLMOnly(item);
                const focused = idx === focusedIndex;
                return (
                  <tr
                    key={item.matchId}
                    data-testid={`queue-row-${item.matchId}`}
                    data-llm-only={llmOnly ? "true" : undefined}
                    data-focused={focused ? "true" : undefined}
                    onClick={() => setSelectedItem(item)}
                    onMouseEnter={() => setFocusedIndex(idx)}
                    className={`group border-t border-border transition-colors cursor-pointer ${
                      focused ? "bg-muted/40 ring-1 ring-inset ring-accent/40" : "hover:bg-muted/30"
                    }`}
                  >
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2 min-w-0">
                        {llmOnly && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span
                                data-testid={`llm-only-badge-${item.matchId}`}
                                className="inline-flex items-center rounded bg-warning/10 px-1 py-0.5 text-warning-foreground"
                              >
                                <Sparkles className="h-2.5 w-2.5" />
                              </span>
                            </TooltipTrigger>
                            <TooltipContent side="top">
                              This match relies only on an LLM semantic guess — verify carefully.
                            </TooltipContent>
                          </Tooltip>
                        )}
                        {item.docSource.url ? (
                          <a
                            href={item.docSource.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 font-medium text-foreground hover:text-accent truncate"
                          >
                            <span className="truncate">{item.docSource.title}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" />
                          </a>
                        ) : (
                          <span className="font-medium text-foreground truncate">{item.docSource.title}</span>
                        )}
                      </div>
                      {/* P3 — inline reason preview on Archive rows. Skips other
                          tabs even if lastDecisionReason is set (e.g. an old
                          edit reason on a confirmed row), because the reason is
                          archive-specific reviewer context. Truncates the
                          preview; the Radix tooltip surfaces the full reason
                          on hover, and the drawer still has the canonical view. */}
                      {(item.status === "rejected" || item.status === "deferred") &&
                        item.lastDecisionReason && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <p
                                data-testid={`archive-reason-${item.matchId}`}
                                className="mt-0.5 truncate text-2xs italic text-muted-foreground/70"
                              >
                                “{item.lastDecisionReason}”
                              </p>
                            </TooltipTrigger>
                            <TooltipContent side="top">
                              {item.lastDecisionReason}
                            </TooltipContent>
                          </Tooltip>
                        )}
                    </td>
                    <td className="px-3 py-2.5">
                      <StatusBadge status={item.status} />
                    </td>
                    <td className="px-3 py-2.5 text-muted-foreground">
                      {item.target ? (
                        <span>
                          <span className="text-2xs uppercase tracking-wide text-muted-foreground/70">
                            {item.target.kind}
                          </span>{" "}
                          <span className="text-foreground">{item.target.name}</span>
                        </span>
                      ) : (
                        <span className="text-muted-foreground/60">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-muted-foreground">
                      {item.topSignalType ? (
                        <span>
                          {SIGNAL_LABEL[item.topSignalType] ?? item.topSignalType}
                          {item.signalCount > 1 && (
                            <span className="ml-1 text-2xs text-muted-foreground/70">
                              +{item.signalCount - 1}
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="text-muted-foreground/60">no signals</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <ConfidenceChip score={item.score} />
                    </td>
                    <td className="px-3 py-2.5">
                      <RowActions
                        item={item}
                        focused={focused}
                        pending={pendingMatchId === item.matchId}
                        isViewer={isViewer}
                        onApprove={handleApprove}
                        onReject={handleReject}
                        onDefer={handleDefer}
                        onAssign={handleAssign}
                        onRestore={handleRestore}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {total > 0 && (
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            {showingFrom}–{showingTo} of {total}
          </span>
          <div className="flex items-center gap-1">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1}
              className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-2xs font-medium text-foreground hover:bg-muted transition-colors disabled:opacity-40"
            >
              <ChevronLeft className="h-3 w-3" /> Prev
            </button>
            <button
              onClick={() => setPage((p) => p + 1)}
              disabled={!hasMore}
              className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-2xs font-medium text-foreground hover:bg-muted transition-colors disabled:opacity-40"
            >
              Next <ChevronRight className="h-3 w-3" />
            </button>
          </div>
        </div>
      )}

      <RejectReasonDialog
        item={rejectingItem}
        onClose={() => setRejectingItem(null)}
        onSubmit={(item, reason) => {
          submitReject(item, reason);
          setRejectingItem(null);
        }}
      />
      <KeyboardHelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
      <MatchDrawer
        item={selectedItem}
        // RB-3: source-of-truth `pendingMatchId` covers both surfaces — a row
        // click that locks the row also disables the drawer's actions on that
        // same row, and a drawer click feeds back into the same per-row state
        // (because the page handlers wrap setPendingMatchId). Without this,
        // a reviewer who fired Approve on a row, then opened the drawer for
        // that row mid-flight, could fire a second mutation against the same
        // match.
        pending={selectedItem ? pendingMatchId === selectedItem.matchId : false}
        isViewer={isViewer}
        onClose={() => setSelectedItem(null)}
        onRequestReject={(item) => {
          setSelectedItem(null);
          setRejectingItem(item);
        }}
        onApprove={(item) =>
          handleApprove(item, { onSuccess: () => setSelectedItem(null) })
        }
        onDefer={(item) =>
          handleDefer(item, { onSuccess: () => setSelectedItem(null) })
        }
        onEdit={(item, target) =>
          handleEdit(item, target, { onSuccess: () => setSelectedItem(null) })
        }
        onRestore={(item) => {
          handleRestore(item);
          setSelectedItem(null);
        }}
        onUnconfirm={(item) =>
          handleUnconfirm(item, { onSuccess: () => setSelectedItem(null) })
        }
      />
    </div>
  );
}

// Sub-filter chip row inside Trusted / Archive. Each chip narrows the URL to
// a single underlying MatchStatus; clicking the active chip clears back to the
// parent virtual tab. Visual language mirrors FreshnessTable's filter bar
// (bg-surface-subtle/30 strip, ListFilter icon, accent-toned active chip).
function SubFilter({
  testIdPrefix,
  containerTestId,
  chips,
  parentTab,
  activeStatus,
  onSelect,
}: {
  testIdPrefix: string;
  containerTestId: string;
  chips: ReadonlyArray<{ value: QueueTab; label: string }>;
  parentTab: QueueTab;
  activeStatus: QueueTab;
  onSelect: (status: QueueTab) => void;
}) {
  return (
    <div
      data-testid={containerTestId}
      className="flex items-center gap-1.5 border-b border-border px-3 bg-surface-subtle/30 py-1.5"
    >
      <ListFilter className="h-3 w-3 text-muted-foreground/50 shrink-0 mr-0.5" />
      {chips.map((chip) => {
        const active = activeStatus === chip.value;
        return (
          <button
            key={chip.value}
            type="button"
            // Toggle: clicking the active chip clears back to the parent tab.
            onClick={() => onSelect(active ? parentTab : chip.value)}
            data-testid={`${testIdPrefix}-${chip.value}`}
            data-active={active ? "true" : undefined}
            className={`flex items-center gap-1 rounded-md px-2 py-1 text-2xs font-medium transition-all ${
              active
                ? "bg-accent/10 text-accent border border-accent/20"
                : "text-muted-foreground hover:text-foreground hover:bg-muted/50 border border-transparent"
            }`}
          >
            {chip.label}
          </button>
        );
      })}
    </div>
  );
}

// Reads tab counts from the canonical /api/v1/matches/queue/summary endpoint.
// One fetch per page render — same numbers the Freshness "Needs review" badge
// uses, so the two surfaces cannot drift apart. Trusted tabs (auto_linked,
// confirmed) read from `summary.trusted` and are visually distinguished from
// the action-required ones via the lock-style chip.
function QueueTabBar({
  tabs,
  onSelect,
}: {
  tabs: ReadonlyArray<TabDef & { active: boolean }>;
  onSelect: (status: QueueTab) => void;
}) {
  const { data } = useQueueSummary();
  return (
    <div className="flex items-center gap-0.5 border-b border-border">
      {tabs.map((tab) => {
        const count = data ? tab.count(data) : undefined;
        const tooltipText = tab.trusted
          ? "Trusted by the engine — read-only"
          : tab.archived
            ? "Past decisions — terminal audit history"
            : null;
        // tab.target overrides the default landing — see TabDef. The
        // active-state check still uses `tab.status` so highlighting
        // works regardless of which underlying status the URL ends on.
        const button = (
          <button
            key={tab.status}
            onClick={() => onSelect(tab.target ?? tab.status)}
            data-trusted={tab.trusted ? "true" : undefined}
            data-archived={tab.archived ? "true" : undefined}
            className={`relative px-3 pb-2 pt-1 text-xs font-medium transition-colors flex items-center gap-1.5 ${
              tab.archived ? "ml-auto" : ""
            } ${tab.active ? "text-foreground" : "text-muted-foreground hover:text-foreground"}`}
          >
            {tab.trusted && (
              <Check
                aria-hidden="true"
                className={`h-3 w-3 ${tab.active ? "text-success" : "text-success/60"}`}
              />
            )}
            {tab.archived && (
              <Archive
                aria-hidden="true"
                className={`h-3 w-3 ${tab.active ? "text-foreground" : "text-muted-foreground"}`}
              />
            )}
            {tab.label}
            {count !== undefined && (
              <span
                data-testid={`tab-count-${tab.status}`}
                className={`rounded px-1.5 py-0.5 text-2xs font-semibold tabular-nums ${
                  tab.active
                    ? tab.trusted
                      ? "bg-success/10 text-success"
                      : tab.archived
                        ? "bg-muted text-foreground"
                        : "bg-accent/10 text-accent"
                    : "bg-surface-subtle text-muted-foreground"
                }`}
              >
                {count}
              </span>
            )}
            {tab.active && (
              <span
                className={`absolute bottom-0 left-0 right-0 h-0.5 rounded-full ${
                  tab.trusted ? "bg-success" : tab.archived ? "bg-muted-foreground/40" : "bg-accent"
                }`}
              />
            )}
          </button>
        );
        if (!tooltipText) return button;
        return (
          <Tooltip key={tab.status}>
            <TooltipTrigger asChild>{button}</TooltipTrigger>
            <TooltipContent side="bottom">{tooltipText}</TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}

function RejectReasonDialog({
  item,
  onClose,
  onSubmit,
}: {
  item: ReviewQueueItem | null;
  onClose: () => void;
  onSubmit: (item: ReviewQueueItem, reason: string) => void;
}) {
  const [preset, setPreset] = useState<string | null>(null);
  const [text, setText] = useState("");

  useEffect(() => {
    if (item) {
      setPreset(null);
      setText("");
    }
  }, [item]);

  const reason = text.trim() ? text.trim() : preset ?? "";
  const canSubmit = reason.length > 0;

  return (
    <Dialog open={item !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent data-testid="reject-reason-dialog" className="max-w-md">
        <DialogHeader>
          <DialogTitle>Reject match?</DialogTitle>
          <DialogDescription>
            {item ? (
              <>Tell us why <span className="font-medium text-foreground">{item.docSource.title}</span> doesn't belong to this target. The reason is stored on the decision log.</>
            ) : null}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {REJECT_REASON_PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                data-testid={`reject-preset-${p.replace(/\s+/g, "-").toLowerCase()}`}
                onClick={() => { setPreset(p); setText(""); }}
                className={`rounded border px-2 py-1 text-2xs transition-colors ${
                  preset === p && !text
                    ? "border-destructive/40 bg-destructive/10 text-destructive"
                    : "border-border text-muted-foreground hover:bg-muted"
                }`}
              >
                {p}
              </button>
            ))}
          </div>
          <textarea
            data-testid="reject-reason-text"
            placeholder="Or write a custom reason…"
            value={text}
            onChange={(e) => { setText(e.target.value); if (e.target.value) setPreset(null); }}
            rows={3}
            className="w-full rounded border border-border bg-background px-2 py-1.5 text-2xs"
          />
        </div>
        <DialogFooter>
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-border px-3 py-1.5 text-2xs font-medium text-foreground hover:bg-muted transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            data-testid="reject-submit"
            disabled={!canSubmit || !item}
            onClick={() => { if (item && canSubmit) onSubmit(item, reason); }}
            className="rounded bg-destructive px-3 py-1.5 text-2xs font-medium text-destructive-foreground hover:brightness-110 transition-all disabled:opacity-40"
          >
            Reject
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function KeyboardHelpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent data-testid="keyboard-help-dialog" className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>Triage faster without leaving the keyboard.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2 text-2xs">
          {[
            ["j / ↓", "Move focus down"],
            ["k / ↑", "Move focus up"],
            ["Enter", "Open evidence drawer"],
            ["a", "Approve / Assign focused match"],
            ["r", "Reject focused match"],
            ["d", "Defer focused match"],
            ["u", "Restore focused archived match"],
            ["/", "Focus search"],
            ["Esc", "Close drawer / dialog"],
            ["?", "Open this help"],
          ].map(([key, desc]) => (
            <div key={key} className="flex items-center justify-between">
              <span className="text-muted-foreground">{desc}</span>
              <kbd className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-foreground">
                {key}
              </kbd>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function MatchDrawer({
  item,
  pending,
  isViewer,
  onClose,
  onRequestReject,
  onApprove,
  onDefer,
  onEdit,
  onRestore,
  onUnconfirm,
}: {
  item: ReviewQueueItem | null;
  pending: boolean;
  isViewer: boolean;
  onClose: () => void;
  onRequestReject: (item: ReviewQueueItem) => void;
  onApprove: (item: ReviewQueueItem) => void;
  onDefer: (item: ReviewQueueItem) => void;
  onEdit: (item: ReviewQueueItem, target: Pick<MatchTarget, "kind" | "id">) => void;
  onRestore: (item: ReviewQueueItem) => void;
  onUnconfirm: (item: ReviewQueueItem) => void;
}) {
  const matchId = item?.matchId ?? null;
  const { data, isLoading, error } = useMatchEvidence(matchId);

  useEffect(() => {
    if (!item) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [item, onClose]);

  if (!item) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex justify-end" data-testid="match-drawer">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className="absolute inset-0 bg-foreground/5 backdrop-blur-[2px]"
          onClick={onClose}
          data-testid="match-drawer-backdrop"
        />
        <motion.div
          initial={{ x: "100%" }}
          animate={{ x: 0 }}
          exit={{ x: "100%" }}
          transition={{ type: "spring", damping: 30, stiffness: 350 }}
          className="relative w-full max-w-[480px] bg-card border-l border-border overflow-y-auto"
          style={{ boxShadow: "var(--card-shadow-hover)" }}
        >
          <div className="sticky top-0 z-10 border-b border-border bg-card px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                {item.docSource.url ? (
                  <a
                    href={item.docSource.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-sm font-semibold text-foreground hover:text-accent leading-snug"
                  >
                    <span className="truncate">{item.docSource.title}</span>
                    <ExternalLink className="h-3 w-3 shrink-0" />
                  </a>
                ) : (
                  <h2 className="text-sm font-semibold text-foreground leading-snug truncate">
                    {item.docSource.title}
                  </h2>
                )}
                <div className="mt-1 text-2xs text-muted-foreground uppercase tracking-wide">
                  {item.docSource.provider}
                </div>
              </div>
              <button
                onClick={onClose}
                data-testid="match-drawer-close"
                aria-label="Close"
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="px-4 py-4">
            {isLoading && (
              <div className="flex items-center gap-2 text-2xs text-muted-foreground" data-testid="match-drawer-loading">
                <Loader2 className="h-3 w-3 animate-spin" /> Loading evidence…
              </div>
            )}
            {error && (
              <p className="text-2xs text-destructive" data-testid="match-drawer-error">
                Failed to load evidence.
              </p>
            )}
            {data && (
              <MatchEvidencePanel
                evidence={data}
                pending={pending}
                isViewer={isViewer}
                onApprove={() => onApprove(item)}
                onReject={() => onRequestReject(item)}
                onDefer={() => onDefer(item)}
                onEdit={(_id, target) => onEdit(item, target)}
                onRestore={() => onRestore(item)}
                onUnconfirm={() => onUnconfirm(item)}
              />
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
