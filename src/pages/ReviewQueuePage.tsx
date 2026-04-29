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
  useMatchEvidence,
  type ReviewQueueItem,
  type QueueSummary,
  type QueueTab,
} from "@/hooks/useMatchEvidence";
import { useToast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import MatchEvidencePanel from "@/components/dashboard/MatchEvidencePanel";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

// Tab order matches reviewer flow: action-required first, then trusted
// (read-only audit), then archive (terminal history). The `trusted` flag drives
// success-toned styling and pulls counts from `summary.trusted` so they never
// pollute the action-required total. `archived` drives muted styling.
//
// Three virtual statuses each fold a pair of MatchStatus values into one tab:
//   - "open"    = needs_review + unmapped   (same reviewer job)
//   - "trusted" = auto_linked + confirmed   (engine-trust vs. human-trust is
//                                            an audit detail, not a workspace)
//   - "archive" = rejected + deferred       (deferred is HUMAN_LOCKED with no
//                                            resurface path → both terminal)
// Engine-level distinctions surface per-row via StatusBadge / ConfidenceChip.
type TabDef = {
  status: QueueTab;
  label: string;
  trusted?: boolean;
  archived?: boolean;
  count: (s: QueueSummary) => number;
};

const STATUS_TABS: ReadonlyArray<TabDef> = [
  { status: "open", label: "Open", count: (s) => s.actionRequired },
  {
    status: "trusted",
    label: "Trusted",
    trusted: true,
    count: (s) => s.trusted.auto_linked + s.trusted.confirmed,
  },
  {
    status: "archive",
    label: "Archive",
    archived: true,
    count: (s) => s.buckets.rejected + s.buckets.deferred,
  },
];

// All status values the URL may carry. Includes the three virtual tabs plus
// the raw enum values used as sub-filter chips inside Trusted/Archive.
const VALID_STATUS_PARAMS: ReadonlySet<QueueTab> = new Set<QueueTab>([
  "open",
  "trusted",
  "auto_linked",
  "confirmed",
  "archive",
  "rejected",
  "deferred",
]);

// Backwards-compat: legacy NR-1 deep links and saved bookmarks may carry
// ?status=needs_review or ?status=unmapped. Both now resolve to the unified
// "open" tab so old URLs keep working without a 404 or empty-state regression.
function parseStatusParam(raw: string | null): QueueTab {
  if (raw === "needs_review" || raw === "unmapped") return "open";
  if (raw && VALID_STATUS_PARAMS.has(raw as QueueTab)) return raw as QueueTab;
  return "open";
}

// auto_linked/confirmed URLs open Trusted with the matching chip selected;
// rejected/deferred URLs do the same for Archive. Old bookmarks keep landing
// on a sensible view instead of a missing tab.
function activeTabFor(status: QueueTab): QueueTab {
  if (status === "auto_linked" || status === "confirmed") return "trusted";
  if (status === "rejected" || status === "deferred") return "archive";
  return status;
}

// Sub-filter chips drill into one underlying status. Clicking an inactive chip
// selects it; clicking the active chip clears back to the parent virtual tab.
// No "All" sentinel — the parent tab itself fills that role (mirrors Freshness).
const TRUSTED_FILTERS: ReadonlyArray<{ value: QueueTab; label: string }> = [
  { value: "auto_linked", label: "Auto-linked" },
  { value: "confirmed", label: "Confirmed" },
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

// Statuses where the row's API actions can actually fire. Mirrors
// REVIEWABLE_STATUSES in @antatlas/shared/matching/matchReview.ts:
// human-locked statuses (confirmed/rejected/deferred) and unmapped (no target)
// don't render action buttons — the row is still clickable to open the drawer.
const ACTIONABLE_STATUSES: ReadonlySet<MatchStatus> = new Set<MatchStatus>([
  "needs_review",
  "auto_linked",
]);

// Tooltip explaining why the row's action column is empty. Stops reviewers from
// concluding "the page is broken" when they see a `—` cell with no buttons.
const NON_ACTIONABLE_REASON: Record<MatchStatus, string> = {
  unmapped: "No target to act on. Open the row to assign one.",
  confirmed: "Already confirmed by a reviewer.",
  rejected: "Rejected — see the row's drawer for the reason.",
  deferred: "Deferred — open the row to revive.",
  // Filled for completeness; ACTIONABLE_STATUSES short-circuits before lookup.
  needs_review: "",
  auto_linked: "",
};

function StatusBadge({ status }: { status: MatchStatus }) {
  const meta = STATUS_BADGE[status];
  return (
    <span
      data-testid="status-badge"
      data-status={status}
      title={meta.title}
      className={`rounded px-1.5 py-0.5 text-2xs font-medium ${meta.cls}`}
    >
      {meta.label}
    </span>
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
    <span
      data-testid="confidence-chip"
      data-confidence-tier={label.toLowerCase()}
      title={`Score: ${rounded}`}
      className={`rounded px-1.5 py-0.5 text-2xs font-medium tabular-nums ${cls}`}
    >
      {label}
    </span>
  );
}

// Row-level triage actions. Visual hierarchy:
//   - Approve = primary (filled success tone, keeps its label).
//   - Reject + Defer = icon-only ghost buttons with tooltips — they're rare
//     paths and shouldn't compete with Approve for attention.
// Default opacity 70% on idle rows; bumps to 100% on row hover or keyboard
// focus so the column reads quietly when scanning a long queue but stays
// fully visible when you're acting on a row. Returns null on non-actionable
// statuses (confirmed/rejected/deferred/unmapped) — the API would reject the
// call anyway, so showing dead buttons is just noise.
//
// `pending` is per-row (RA-3): only the row whose mutation is in flight
// disables and shows a spinner. Other rows stay clickable so the reviewer
// can keep triaging while one request is on the wire. Single-slot — only
// one mutation in flight at a time, matching the reviewer's mental model.
function RowActions({
  item,
  focused,
  pending,
  onApprove,
  onReject,
  onDefer,
}: {
  item: ReviewQueueItem;
  focused: boolean;
  pending: boolean;
  onApprove: (item: ReviewQueueItem) => void;
  onReject: (item: ReviewQueueItem) => void;
  onDefer: (item: ReviewQueueItem) => void;
}) {
  if (!ACTIONABLE_STATUSES.has(item.status)) {
    return (
      <span
        data-testid={`row-actions-empty-${item.matchId}`}
        title={NON_ACTIONABLE_REASON[item.status]}
        className="text-muted-foreground/40 text-2xs"
      >
        —
      </span>
    );
  }
  return (
    <div
      className={`flex items-center justify-end gap-0.5 transition-opacity ${
        focused ? "opacity-100" : "opacity-70 group-hover:opacity-100"
      }`}
    >
      <button
        data-testid={`approve-${item.matchId}`}
        onClick={(e) => { e.stopPropagation(); onApprove(item); }}
        disabled={pending}
        title={item.status === "auto_linked" ? "Confirm match (a)" : "Approve match (a)"}
        className="inline-flex items-center gap-1 rounded-md bg-success/10 px-2.5 py-1 text-2xs font-semibold text-success hover:bg-success/20 transition-colors disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/40"
      >
        {pending ? (
          <Loader2 data-testid={`approve-pending-${item.matchId}`} className="h-3 w-3 animate-spin" />
        ) : (
          <Check className="h-3 w-3" />
        )}
        {/* RA-5: "Confirm" reads honestly when the engine has already linked
            the row (auto_linked). "Approve" reads honestly for needs_review,
            where the engine has only proposed a candidate. */}
        {item.status === "auto_linked" ? "Confirm" : "Approve"}
      </button>
      <button
        data-testid={`reject-${item.matchId}`}
        onClick={(e) => { e.stopPropagation(); onReject(item); }}
        disabled={pending}
        title="Reject match (r)"
        aria-label="Reject match"
        className="inline-flex items-center justify-center rounded-md p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive/30"
      >
        <X className="h-3.5 w-3.5" />
      </button>
      <button
        data-testid={`defer-${item.matchId}`}
        onClick={(e) => { e.stopPropagation(); onDefer(item); }}
        disabled={pending}
        title="Defer match (d)"
        aria-label="Defer match"
        className="inline-flex items-center justify-center rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
      >
        <Clock className="h-3.5 w-3.5" />
      </button>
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

  const { data, isLoading, isError, error } = useReviewQueue({ status, q, page, pageSize: PAGE_SIZE });
  const approve = useApproveMatch();
  const reject = useRejectMatch();
  const defer = useDeferMatch();
  const revive = useReviveMatch();
  const edit = useEditMatch();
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
    // Preserve q across tab switches so a reviewer can sweep one search query
    // through Open → Trusted → Archive without retyping.
    const params = new URLSearchParams();
    params.set("status", next);
    if (q) params.set("q", q);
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
          // RB-1: no Undo here. confirmed is HUMAN_LOCKED (REVIEWABLE_STATUSES
          // in matchReview.ts) so defer.mutate would 409 — pre-RA-4 that failed
          // silently, post-RA-4 the optimistic patch makes it visibly flicker.
          // Dropping the button until a real `unconfirm` backend action exists.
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
              description: formatError(err, "Something went wrong while approving."),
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
              description: formatError(err, "Something went wrong while rejecting."),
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
                      { matchId: item.matchId, reason: "undo defer" },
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
              description: formatError(err, "Something went wrong while deferring."),
              variant: "destructive",
            }),
          onSettled: () =>
            setPendingMatchId((prev) => (prev === item.matchId ? null : prev)),
        },
      );
    },
    [defer, revive, toast],
  );

  const handleEdit = useCallback(
    (
      item: ReviewQueueItem,
      target: Pick<MatchTarget, "kind" | "id">,
      opts?: { onSuccess?: () => void },
    ) => {
      setPendingMatchId(item.matchId);
      edit.mutate(
        { matchId: item.matchId, target, reason: "edited from review queue" },
        {
          onSuccess: () => {
            toast({
              title: "Target updated",
              description: item.docSource.title,
            });
            opts?.onSuccess?.();
          },
          onError: (err: unknown) =>
            toast({
              title: "Edit failed",
              description: formatError(err, "Something went wrong while editing."),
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
          if (item && pendingMatchId !== item.matchId) {
            e.preventDefault();
            handleApprove(item);
          }
          break;
        }
        case "r": {
          const item = items[focusedIndex];
          if (item && pendingMatchId !== item.matchId) {
            e.preventDefault();
            handleReject(item);
          }
          break;
        }
        case "d": {
          const item = items[focusedIndex];
          if (item && pendingMatchId !== item.matchId) {
            e.preventDefault();
            handleDefer(item);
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
  }, [items, focusedIndex, selectedItem, rejectingItem, helpOpen, pendingMatchId, handleApprove, handleReject, handleDefer]);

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

        {/* Filter bar — only on tabs that have sub-filters. Same shape as
            FreshnessTable's filter row: bg-surface-subtle/30 strip, ListFilter
            icon, accent-toned active chips. */}
        {activeTab === "trusted" && (
          <SubFilter
            testIdPrefix="trusted-filter"
            containerTestId="trusted-subfilter"
            chips={TRUSTED_FILTERS}
            parentTab="trusted"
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
                          <span
                            data-testid={`llm-only-badge-${item.matchId}`}
                            title="This match relies only on an LLM semantic guess — verify carefully."
                            className="inline-flex items-center rounded bg-warning/10 px-1 py-0.5 text-warning-foreground"
                          >
                            <Sparkles className="h-2.5 w-2.5" />
                          </span>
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
                        onApprove={handleApprove}
                        onReject={handleReject}
                        onDefer={handleDefer}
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
        return (
          <button
            key={tab.status}
            onClick={() => onSelect(tab.status)}
            data-trusted={tab.trusted ? "true" : undefined}
            data-archived={tab.archived ? "true" : undefined}
            title={
              tab.trusted
                ? "Trusted by the engine — read-only"
                : tab.archived
                  ? "Past decisions — terminal audit history"
                  : undefined
            }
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
            ["a", "Approve / confirm focused match"],
            ["r", "Reject focused match"],
            ["d", "Defer focused match"],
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
  onClose,
  onRequestReject,
  onApprove,
  onDefer,
  onEdit,
}: {
  item: ReviewQueueItem | null;
  pending: boolean;
  onClose: () => void;
  onRequestReject: (item: ReviewQueueItem) => void;
  onApprove: (item: ReviewQueueItem) => void;
  onDefer: (item: ReviewQueueItem) => void;
  onEdit: (item: ReviewQueueItem, target: Pick<MatchTarget, "kind" | "id">) => void;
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
                onApprove={() => onApprove(item)}
                onReject={() => onRequestReject(item)}
                onDefer={() => onDefer(item)}
                onEdit={(_id, target) => onEdit(item, target)}
              />
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
