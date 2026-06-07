import type { CommitDetail, FreshnessItem } from "@/data/types";

const COMMIT_TYPE_PATTERN = /^(\w+)(?:\(.+?\))?!?:\s/;

export type CommitType =
  | "feat"
  | "fix"
  | "refactor"
  | "perf"
  | "docs"
  | "chore"
  | "ci"
  | "test"
  | "other";

// Conventional-commits prefixes the client recognizes. NOTE: the server's
// `CommitKind` vocabulary (`packages/shared/src/utils/commitKind.ts`) is
// wider — it also includes `build`, `style`, and `revert`. Until P1.1 lands
// (the client preferring server-parsed `commitKind`), we map those three to
// `"other"` here by excluding them from KNOWN_TYPES. This matches what the
// pill helpers render via their `default:` branch — so the visible behavior
// is unchanged, but the type-cast `return raw as CommitType` is now honest
// (no `build`/`style` slipping through the union).
const KNOWN_TYPES = new Set<string>([
  "feat", "fix", "refactor", "perf", "docs",
  "chore", "ci", "test",
]);

/**
 * Classify a commit by type.
 *
 * P1.1 — when `serverKind` is provided (the value parsed by the backend
 * `parseCommitKind` at webhook ingest and exposed via the freshness API),
 * trust it as the source of truth. The frontend's own regex is a fallback
 * for legacy rows + mock fixtures that don't carry `commitKind`.
 *
 * Server vocabulary the client doesn't represent — `build`, `style`,
 * `revert` — map to `"other"` rather than slip through an unsafe cast.
 * This matches the pill / color helpers' `default:` branches today.
 */
export function parseCommitType(message: string, serverKind?: string | null): CommitType {
  if (serverKind) {
    const k = serverKind.toLowerCase();
    if (KNOWN_TYPES.has(k)) return k as CommitType;
    return "other";
  }
  const match = message.match(COMMIT_TYPE_PATTERN);
  if (!match) return "other";
  const raw = match[1].toLowerCase();
  if (KNOWN_TYPES.has(raw)) return raw as CommitType;
  return "other";
}

/** Lower number = higher significance for display ordering. */
export const TYPE_SIGNIFICANCE: Record<string, number> = {
  feat: 0,
  fix: 1,
  refactor: 2,
  perf: 3,
  test: 4,
  other: 5,
  chore: 6,
  ci: 7,
  build: 7,
  style: 8,
  docs: 9,
};

export interface ImpactSummary {
  types: { type: CommitType; count: number }[];
  fileCount: number;
  totalCommits: number;
  /**
   * P2.3 (2026-05-14) — true when EVERY commit in this row is a kind the
   * backend's `commitKindMultiplier` downweights to 0.5x. The freshness
   * algorithm has already counted these rows as low-priority; the UI
   * surfaces a "(low impact)" badge so reviewers don't waste attention
   * on rows the system itself considers low-signal.
   *
   * False when:
   *   - There are NO commits at all (empty row — nothing to downweight).
   *   - ANY commit is a high-impact kind (feat/fix/perf/revert/other).
   *
   * Mirrors `COMMIT_KIND_MULTIPLIER` in `packages/shared/src/utils/commitKind.ts:39-50`.
   */
  isLowImpact: boolean;
}

/**
 * The client-side view of the server's `commitKindMultiplier === 0.5`
 * set. Kept in sync with `packages/shared/src/utils/commitKind.ts`. If
 * the backend's multiplier table changes, update both — there's no
 * cross-package import path established for the frontend today.
 *
 * Note: `"style"` and `"build"` map to `"other"` on the client (they're
 * server-only kinds), so the set lives entirely within `CommitType`.
 */
export const LOW_IMPACT_TYPES: ReadonlySet<CommitType> = new Set<CommitType>([
  "refactor",
  "chore",
  "ci",
  "docs",
  "test",
]);

// P2.1 (2026-05-14) — impact-classification telemetry.
//
// Why: if >50% of an org's commits classify as "other", the Impact
// column degenerates into a uniform muted blob and the feature loses
// signal value. Track this per-org so we can see which pilots need
// further classification heuristics (P2.2 filesChanged-based already
// shipped 2026-05-14 — this metric measures whether it was enough).
//
// Out of scope for this commit: actually wiring to Mixpanel. The
// computation lives here as a pure helper; the emit hook uses
// `console.info` for now with an explicit TODO. Wiring requires
// installing `mixpanel-browser`, env-var setup, and a privacy review —
// tracked separately in `antatlas-api/docs/backlog/impact-commit-type-flow-audit.md`.

export interface ImpactClassificationStats {
  /** Total commits across all rows passed in. */
  totalCommits: number;
  /** Subset that parsed (via parseCommitType) as "other". */
  otherCount: number;
  /**
   * `otherCount / totalCommits` as a 0..1 fraction. NaN-safe: returns 0
   * when `totalCommits === 0` rather than NaN (a metric backend would
   * choke on the latter).
   */
  otherPct: number;
}

/**
 * Compute the cross-row "other" classification rate for a freshness
 * page. Pure / deterministic / testable; the caller decides when to
 * emit (typically once per dashboard load via useEffect).
 */
export function computeImpactClassificationStats(
  items: ReadonlyArray<FreshnessItem>,
): ImpactClassificationStats {
  let totalCommits = 0;
  let otherCount = 0;
  for (const item of items) {
    for (const commit of item.commits) {
      totalCommits++;
      if (parseCommitType(commit.message, commit.commitKind) === "other") {
        otherCount++;
      }
    }
  }
  return {
    totalCommits,
    otherCount,
    otherPct: totalCommits > 0 ? otherCount / totalCommits : 0,
  };
}

/**
 * Decide whether the telemetry emit hook should fire on the current
 * render. Extracted as a pure helper so the dedup contract is
 * independently testable (the useEffect wrapper is mechanical).
 *
 * Returns the new dedup key when emit SHOULD fire; null otherwise.
 * The caller stores the returned key in a ref and skips re-emitting
 * while subsequent calls return the same key.
 *
 * Decision rules:
 *   • `totalCommits === 0` → null (nothing meaningful to report; avoid
 *     emitting "all empty" pings)
 *   • new key (orgId:totalCommits:otherCount) matches prev → null
 *   • otherwise → the new key string
 */
export function nextImpactTelemetryKey(
  orgId: string,
  stats: ImpactClassificationStats,
  prevKey: string,
): string | null {
  if (stats.totalCommits === 0) return null;
  const key = `${orgId}:${stats.totalCommits}:${stats.otherCount}`;
  if (key === prevKey) return null;
  return key;
}

export function summarizeImpact(commits: CommitDetail[]): ImpactSummary {
  if (commits.length === 0) {
    return { types: [], fileCount: 0, totalCommits: 0, isLowImpact: false };
  }

  const typeCounts = new Map<CommitType, number>();
  commits.forEach((c) => {
    // P1.1 — pass commitKind so the server-parsed value wins when present.
    const type = parseCommitType(c.message, c.commitKind);
    typeCounts.set(type, (typeCounts.get(type) || 0) + 1);
  });

  const types = [...typeCounts.entries()]
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => (TYPE_SIGNIFICANCE[a.type] ?? 5) - (TYPE_SIGNIFICANCE[b.type] ?? 5));

  const fileCount = new Set(commits.flatMap((c) => c.filesChanged)).size;

  // P2.3 — every commit a low-impact kind → row is downweighted by the
  // algorithm. `every` on an array of distinct types means ALL distinct
  // types must be low-impact (and `commits.length > 0` here, so at least
  // one type exists).
  const isLowImpact = types.every(({ type }) => LOW_IMPACT_TYPES.has(type));

  return { types, fileCount, totalCommits: commits.length, isLowImpact };
}

export function commitTypeColor(type: CommitType): string {
  switch (type) {
    case "feat": return "text-accent";
    case "fix": return "text-warning-foreground";
    case "refactor": return "text-text-secondary";
    default: return "text-muted-foreground";
  }
}

/**
 * Pill styling per commit type — border + tinted background + text color.
 *
 * Used by the dashboard's Impact column to surface "is this a feat / fix /
 * other?" as a status pill rather than inline colored text. Four visual
 * tiers, matching the existing color-significance hierarchy:
 *
 *   • Primary (feat)            → accent
 *   • Warning (fix)             → warning
 *   • Neutral (refactor/perf)   → surface-subtle
 *   • Quiet (everything else)   → muted
 *
 * The base layout classes (`inline-flex items-center rounded border …`)
 * live in the JSX so a future caller can compose its own padding/size
 * without forking the colors. The BREAKING pill in FreshnessEvidenceList
 * follows the same shape.
 */
export function commitTypePillClasses(type: CommitType): string {
  switch (type) {
    case "feat":
      return "border-accent/40 bg-accent/10 text-accent";
    case "fix":
      return "border-warning/40 bg-warning/10 text-warning-foreground";
    case "refactor":
    case "perf":
      return "border-border bg-surface-subtle text-text-secondary";
    default:
      return "border-muted-foreground/15 bg-muted/30 text-muted-foreground";
  }
}

/**
 * Human-readable label per commit type. Used as the tooltip / aria-label
 * on Impact-column pills so a non-engineer reviewer reads "Bug fix" on
 * hover instead of just "fix". Single source of truth — DetailPanel's
 * `CHANGE_GROUP_CONFIG.heading` consumes this so the two surfaces can't
 * drift out of sync.
 */
export const CHANGE_TYPE_LABEL: Record<CommitType, string> = {
  feat: "New feature",
  fix: "Bug fix",
  refactor: "Code reorganization",
  perf: "Performance",
  docs: "Documentation",
  chore: "Chore",
  ci: "CI / build infra",
  test: "Tests",
  other: "Other change",
};

/**
 * Standard git short-SHA — first 7 hex chars. Used in every commit-pill
 * in the dashboard to keep the row compact. Centralized here so the
 * truncation length stays consistent across surfaces (DetailPanel,
 * FreshnessEvidenceList, ProposalRow).
 */
export function shortSha(sha: string): string {
  return sha.slice(0, 7);
}

// ── Priority computation ────────────────────────────────────────────

export type PriorityLevel = "critical" | "high" | "medium" | "low";

const CHANGE_TYPE_WEIGHT: Record<string, number> = {
  feat: 3,
  fix: 2.5,
  refactor: 1.5,
  perf: 1.5,
  test: 0.5,
  other: 1,
  chore: 0.5,
  ci: 0.3,
  build: 0.3,
  style: 0.2,
  docs: 0.2,
};

/**
 * Derives a review priority from drift age, commit count, and change types.
 * Score = staleDays × sum(commitTypeWeights). Thresholds map to levels.
 */
export function computePriority(item: FreshnessItem): { level: PriorityLevel; score: number } {
  if (item.staleDays === 0) return { level: "low", score: 0 };
  if (item.commits.length === 0) return { level: "low", score: item.staleDays * 0.5 };

  const changeWeight = item.commits.reduce((sum, c) => {
    // P1.1 — pass commitKind so the server-parsed value wins when present.
    const type = parseCommitType(c.message, c.commitKind);
    return sum + (CHANGE_TYPE_WEIGHT[type] ?? 1);
  }, 0);

  const score = item.staleDays * changeWeight;

  // ATL-033 (2026-06-07) — Threshold rationale + recalibration trigger.
  //
  // Numbers are seeded from a hand-tuned mapping at MVP time:
  //   - low      :  score < 15   (e.g., 14d × 1.0 feat — slightly drifty)
  //   - medium   : 15 ≤ score < 40   (e.g., 20d × 2.0 feat+fix)
  //   - high     : 40 ≤ score < 120  (e.g., 30d × 3.0 — multi-commit drift)
  //   - critical : score ≥ 120  (e.g., 30d × 4.0 — major refactor zone)
  //
  // The original review-trio Principal #3 risk: "once commits become
  // real, the score distribution may collapse into one bucket and the
  // Priority column becomes uniform / dead-weight." Recalibration is
  // GATED on real-data evidence — not speculative tuning.
  //
  // Recalibration trigger: when any pilot org's priority histogram
  // shows ≥80% of non-fresh rows in a single bucket for two weeks,
  // either rescale these constants OR move them behind a per-org
  // `OrganizationSettings.priorityThresholds` JSON field. Until then,
  // hand-tuned constants are honest defaults — over-engineering a
  // per-org knob now is solving a problem that may never appear.
  let level: PriorityLevel;
  if (score >= 120) level = "critical";
  else if (score >= 40) level = "high";
  else if (score >= 15) level = "medium";
  else level = "low";

  return { level, score };
}

export const PRIORITY_CONFIG: Record<PriorityLevel, { label: string; className: string }> = {
  critical: { label: "Critical", className: "text-destructive" },
  high: { label: "High", className: "text-warning-foreground" },
  medium: { label: "Medium", className: "text-muted-foreground" },
  low: { label: "Low", className: "text-muted-foreground" },
};
