import type { DocUpdateProposal } from "@/data/types";

// Shared user-facing copy for drafter abstain reasons. Used by both
// the row-level banner (ProposalRow) and the diff-view empty state
// (ProposalDiffView) so the user sees the same explanation regardless
// of which surface they're on.
//
// Adding a new reason requires:
//   1. Append the value here.
//   2. Update the backend DrafterAbstainReason union.
//   3. Verify the row + diff surfaces both render with the new key.
export const DRAFT_ABSTAIN_COPY: Record<NonNullable<DocUpdateProposal["draftError"]>, string> = {
  "no-consent":
    "AntAtlas hasn't been allowed to use page content for AI drafts. Toggle on in Settings → Confluence to enable suggestions.",
  "low-confidence": "The drafter wasn't confident enough to suggest a body.",
  "low-signal": "Not enough signal to draft confidently.",
  evergreen: "This doc is marked evergreen — the drafter never edits evergreen docs.",
  "macro-bearing":
    "This page contains Confluence macros, so the drafter abstained to avoid stripping them.",
  oversized: "The page is larger than the drafter's working limit.",
  "budget-exhausted":
    "The hourly drafting budget for this org is exhausted. Try again in a while.",
  "invalid-output": "The drafter returned an invalid body and abstained.",
};

// Chip-form copy (≤30 chars). Used by inline status chips like
// `TargetStateChip` where the full sentence above would wrap. The banner
// (which uses DRAFT_ABSTAIN_COPY) still carries the full explanation.
export const DRAFT_ABSTAIN_CHIP_COPY: Record<
  NonNullable<DocUpdateProposal["draftError"]>,
  string
> = {
  "no-consent": "AI drafts not allowed",
  "low-confidence": "Low confidence",
  "low-signal": "Low signal",
  evergreen: "Evergreen doc",
  "macro-bearing": "Has Confluence macros",
  oversized: "Page too large",
  "budget-exhausted": "Drafting budget hit",
  "invalid-output": "Invalid output",
};
