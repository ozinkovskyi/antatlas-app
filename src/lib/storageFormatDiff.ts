// E2 — pure utility for diffing Confluence storage-format XHTML at the
// paragraph / block level.
//
// We split each side on block-end boundaries (</p>, </h2>, </h3>, </li>,
// </tr>) and run an LCS-based diff at the block level. The output is a
// stream of DiffBlock entries that `ProposalDiffView` renders as a
// side-by-side view with highlighted changed paragraphs.
//
// Sanitization is allow-list: any tag NOT in ALLOWED_TAGS has its opening
// + closing markers stripped, but its inner text is preserved so the
// reader doesn't see content holes for unknown elements (e.g. Confluence
// `<ac:*>` macros). All attributes are dropped — no class, no id, no
// href — to keep the rendered HTML safe and minimal. The drafter abstains
// on macro-bearing pages so draftBody should be macro-free; currentBody
// may still contain macros and we render them as their inner text.

export const ALLOWED_TAGS = new Set([
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "ul",
  "ol",
  "li",
  "code",
  "pre",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
  "strong",
  "em",
  "br",
]);

const BLOCK_BOUNDARIES = ["</p>", "</h2>", "</h3>", "</h4>", "</li>", "</tr>"];

export type DiffKind = "unchanged" | "added" | "removed" | "modified";

export interface DiffBlock {
  kind: DiffKind;
  /** Sanitized HTML to render on the "before" column (null on a pure addition). */
  beforeHtml: string | null;
  /** Sanitized HTML to render on the "after" column (null on a pure removal). */
  afterHtml: string | null;
}

/**
 * Tokenize a storage-format XHTML string into block-level chunks. Each
 * block keeps the trailing boundary tag so subsequent rendering can
 * recognize whether it's a paragraph, heading, list item, or table row.
 *
 * Trailing whitespace and the wrapping `<body>` (if any) are dropped.
 */
export function tokenizeStorageFormat(xhtml: string): string[] {
  if (!xhtml.trim()) return [];

  const blocks: string[] = [];
  let cursor = 0;
  const lowered = xhtml.toLowerCase();
  while (cursor < xhtml.length) {
    let nextBoundary = -1;
    let nextBoundaryLen = 0;
    for (const boundary of BLOCK_BOUNDARIES) {
      const idx = lowered.indexOf(boundary, cursor);
      if (idx !== -1 && (nextBoundary === -1 || idx < nextBoundary)) {
        nextBoundary = idx;
        nextBoundaryLen = boundary.length;
      }
    }
    if (nextBoundary === -1) {
      const tail = xhtml.slice(cursor).trim();
      if (tail) blocks.push(tail);
      break;
    }
    const block = xhtml.slice(cursor, nextBoundary + nextBoundaryLen).trim();
    if (block) blocks.push(block);
    cursor = nextBoundary + nextBoundaryLen;
  }
  return blocks;
}

/**
 * Strip every tag not in `ALLOWED_TAGS` and remove all attributes from
 * allowed tags. Inner text content is always preserved. Self-closing
 * `<br/>` is normalized to `<br />`.
 *
 * NOTE: this is a deliberately small sanitizer — only the tag names and
 * the angle-bracket runs are examined. Script-injection is prevented by
 * the allow-list (no `<script>`, no event-handler attributes survive).
 */
export function sanitizeAllowList(html: string): string {
  // Match <tagname ... > or </tagname>. We rewrite each match based on
  // whether the tag name is allow-listed.
  return html.replace(/<\/?([a-zA-Z][a-zA-Z0-9:-]*)\b[^>]*>/g, (full, rawTag) => {
    const tag = String(rawTag).toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return "";
    if (full.startsWith("</")) return `</${tag}>`;
    if (tag === "br") return "<br />";
    return `<${tag}>`;
  });
}

/**
 * Compute a paragraph-level diff between two storage-format strings.
 *
 * The algorithm:
 *   1. Tokenize both sides into block streams.
 *   2. Run LCS on the block streams (exact-string equality).
 *   3. Emit `unchanged` for LCS members and `added`/`removed` for the rest.
 *   4. Merge adjacent `removed`+`added` pairs into a single `modified`
 *      block so the UI can render them side-by-side at the same row.
 *
 * Output blocks are sanitized — callers can render their HTML directly.
 */
export function storageFormatDiff(beforeXhtml: string, afterXhtml: string): DiffBlock[] {
  const beforeBlocks = tokenizeStorageFormat(beforeXhtml);
  const afterBlocks = tokenizeStorageFormat(afterXhtml);
  const ops = lcsDiff(beforeBlocks, afterBlocks);
  return mergeAdjacentRemoveAdd(ops);
}

interface DiffOp {
  kind: "unchanged" | "added" | "removed";
  block: string;
}

/** Standard LCS-based diff — returns the merged op stream. */
function lcsDiff(a: string[], b: string[]): DiffOp[] {
  const m = a.length;
  const n = b.length;
  // dp[i][j] = length of LCS of a[0..i] and b[0..j].
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) {
        dp[i]![j] = dp[i - 1]![j - 1]! + 1;
      } else {
        dp[i]![j] = Math.max(dp[i - 1]![j]!, dp[i]![j - 1]!);
      }
    }
  }
  // Walk back to produce the op stream.
  const ops: DiffOp[] = [];
  let i = m;
  let j = n;
  while (i > 0 && j > 0) {
    if (a[i - 1] === b[j - 1]) {
      ops.unshift({ kind: "unchanged", block: a[i - 1]! });
      i--;
      j--;
    } else if (dp[i - 1]![j]! >= dp[i]![j - 1]!) {
      ops.unshift({ kind: "removed", block: a[i - 1]! });
      i--;
    } else {
      ops.unshift({ kind: "added", block: b[j - 1]! });
      j--;
    }
  }
  while (i > 0) {
    ops.unshift({ kind: "removed", block: a[i - 1]! });
    i--;
  }
  while (j > 0) {
    ops.unshift({ kind: "added", block: b[j - 1]! });
    j--;
  }
  return ops;
}

/**
 * Walk the op stream and combine `removed` immediately followed by `added`
 * into a single `modified` DiffBlock. This keeps the rendered diff aligned
 * by row when a paragraph was rewritten in-place rather than wholesale
 * replaced.
 */
function mergeAdjacentRemoveAdd(ops: DiffOp[]): DiffBlock[] {
  const out: DiffBlock[] = [];
  for (let k = 0; k < ops.length; k++) {
    const op = ops[k]!;
    if (op.kind === "unchanged") {
      out.push({
        kind: "unchanged",
        beforeHtml: sanitizeAllowList(op.block),
        afterHtml: sanitizeAllowList(op.block),
      });
      continue;
    }
    // Pair an adjacent removed/added into a single `modified` row regardless
    // of which order the LCS walk produced — the order depends on tie-break
    // direction and doesn't change the semantic meaning.
    const next = ops[k + 1];
    if (op.kind === "removed" && next?.kind === "added") {
      out.push({
        kind: "modified",
        beforeHtml: sanitizeAllowList(op.block),
        afterHtml: sanitizeAllowList(next.block),
      });
      k++;
      continue;
    }
    if (op.kind === "added" && next?.kind === "removed") {
      out.push({
        kind: "modified",
        beforeHtml: sanitizeAllowList(next.block),
        afterHtml: sanitizeAllowList(op.block),
      });
      k++;
      continue;
    }
    if (op.kind === "removed") {
      out.push({
        kind: "removed",
        beforeHtml: sanitizeAllowList(op.block),
        afterHtml: null,
      });
      continue;
    }
    // added
    out.push({
      kind: "added",
      beforeHtml: null,
      afterHtml: sanitizeAllowList(op.block),
    });
  }
  return out;
}
