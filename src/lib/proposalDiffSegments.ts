import type { DiffBlock } from "./storageFormatDiff";

// Number of unchanged blocks rendered above and below each change cluster
// before falling back to a collapsed expander. Matches GitHub's PR review
// default — enough to anchor a change without showing irrelevant content.
export const CONTEXT_BLOCKS = 2;

export type Segment =
  | { readonly kind: "changed"; readonly blocks: readonly DiffBlock[] }
  | { readonly kind: "gap"; readonly blocks: readonly DiffBlock[] };

/**
 * Group DiffBlocks into alternating `changed` segments (each carrying
 * `CONTEXT_BLOCKS` unchanged neighbors above and below) and `gap`
 * segments (runs of unchanged blocks that the user can opt to expand).
 *
 * Adjacent context windows merge so two close changes share one
 * uninterrupted view instead of a tiny expander between them.
 *
 * An all-unchanged stream collapses into a single gap segment so the
 * reviewer can still inspect the doc on demand without seeing it by
 * default.
 */
export function buildSegments(blocks: readonly DiffBlock[]): Segment[] {
  if (blocks.length === 0) return [];

  const changeIndices: number[] = [];
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i]!.kind !== "unchanged") changeIndices.push(i);
  }

  if (changeIndices.length === 0) {
    return [{ kind: "gap", blocks }];
  }

  type Window = { start: number; end: number };
  const windows: Window[] = [];
  for (const idx of changeIndices) {
    const start = Math.max(0, idx - CONTEXT_BLOCKS);
    const end = Math.min(blocks.length - 1, idx + CONTEXT_BLOCKS);
    const last = windows[windows.length - 1];
    if (last && start <= last.end + 1) {
      last.end = Math.max(last.end, end);
    } else {
      windows.push({ start, end });
    }
  }

  const segments: Segment[] = [];
  let cursor = 0;
  for (const w of windows) {
    if (w.start > cursor) {
      segments.push({ kind: "gap", blocks: blocks.slice(cursor, w.start) });
    }
    segments.push({ kind: "changed", blocks: blocks.slice(w.start, w.end + 1) });
    cursor = w.end + 1;
  }
  if (cursor < blocks.length) {
    segments.push({ kind: "gap", blocks: blocks.slice(cursor) });
  }
  return segments;
}
