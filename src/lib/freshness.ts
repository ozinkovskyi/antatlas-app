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

const KNOWN_TYPES = new Set<string>([
  "feat", "fix", "refactor", "perf", "docs",
  "chore", "ci", "test", "build", "style",
]);

export function parseCommitType(message: string): CommitType {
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
}

export function summarizeImpact(commits: CommitDetail[]): ImpactSummary {
  if (commits.length === 0) return { types: [], fileCount: 0, totalCommits: 0 };

  const typeCounts = new Map<CommitType, number>();
  commits.forEach((c) => {
    const type = parseCommitType(c.message);
    typeCounts.set(type, (typeCounts.get(type) || 0) + 1);
  });

  const types = [...typeCounts.entries()]
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => (TYPE_SIGNIFICANCE[a.type] ?? 5) - (TYPE_SIGNIFICANCE[b.type] ?? 5));

  const fileCount = new Set(commits.flatMap((c) => c.filesChanged)).size;

  return { types, fileCount, totalCommits: commits.length };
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
    const type = parseCommitType(c.message);
    return sum + (CHANGE_TYPE_WEIGHT[type] ?? 1);
  }, 0);

  const score = item.staleDays * changeWeight;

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
