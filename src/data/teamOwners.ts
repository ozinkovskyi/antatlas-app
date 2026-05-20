import type { FreshnessItem } from "./types";

/** Commit author → owning team (org-facing names for filters and triage). */
export const COMMIT_AUTHOR_TEAM: Record<string, string> = {
  // Live mock fixtures (freshnessFixtures.json + proposalsFixtures.json)
  "Alex Kim": "Payments Platform",
  "Jordan Lee": "Developer Experience",
  "Sam Rivera": "Web Engineering",
  // Legacy mockData.ts authors (file currently unused; kept for safety)
  "sarah.chen": "Platform Engineering",
  "james.wu": "Runtime & Reliability",
  "alex.rivera": "Data Platform",
  "maria.santos": "Security & Compliance",
  "david.kim": "Commerce Engineering",
};

export function teamForCommitAuthor(author: string): string {
  return COMMIT_AUTHOR_TEAM[author] ?? "Unassigned";
}

/** Distinct teams/owners for this doc page. Prefers server-resolved
 *  CODEOWNERS when present (already deduped, leading `@` stripped); falls
 *  back to the commit-author lookup for repos without a CODEOWNERS file. */
export function teamsForFreshnessItem(item: FreshnessItem): Set<string> {
  if (item.codeowners && item.codeowners.length > 0) {
    return new Set(item.codeowners);
  }
  const teams = new Set<string>();
  item.commits.forEach((c) => teams.add(teamForCommitAuthor(c.author)));
  return teams;
}
