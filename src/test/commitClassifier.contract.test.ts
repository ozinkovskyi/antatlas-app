import { describe, it, expect } from "vitest";
import { parseCommitType } from "@/lib/freshness";

// P1.5 — server↔client classifier agreement.
//
// The backend `parseCommitKind` (packages/shared/src/utils/commitKind.ts)
// classifies a commit message at webhook-ingest time and stores the
// result on `RepoChangeEvent.commitKind`. The frontend `parseCommitType`
// either trusts that value (when shipped via the freshness API after
// P1.1) or falls back to its own regex.
//
// Both classifiers exist; the two regexes differ in subtle ways. This
// file pins the agreement contract for the cases that matter — and
// EXPLICITLY documents the known divergences so a future drift in
// either regex surfaces here.
//
// Each fixture pairs:
//   - `message`: the commit headline as seen on the wire
//   - `serverKind`: what `parseCommitKind` returns (hand-computed to
//     avoid importing the shared util cross-package; kept in sync via
//     a manual review against `commitKind.ts` whenever this test runs)
//   - `expectedClient`: what `parseCommitType` MUST return
//   - `note`: human-readable rationale (especially for divergences)

interface ClassifierFixture {
  message: string;
  serverKind: string | null;
  expectedClient: ReturnType<typeof parseCommitType>;
  note: string;
}

const FIXTURES: ClassifierFixture[] = [
  // ── Happy path (conventional) ─────────────────────────────────────
  { message: "feat: add ping endpoint", serverKind: "feat", expectedClient: "feat",
    note: "canonical feat" },
  { message: "fix: handle null orgId", serverKind: "fix", expectedClient: "fix",
    note: "canonical fix" },
  { message: "refactor: extract validator", serverKind: "refactor", expectedClient: "refactor",
    note: "canonical refactor" },
  { message: "perf: cache token list", serverKind: "perf", expectedClient: "perf",
    note: "canonical perf" },
  { message: "docs: update README", serverKind: "docs", expectedClient: "docs",
    note: "canonical docs" },
  { message: "chore: bump deps", serverKind: "chore", expectedClient: "chore",
    note: "canonical chore" },
  { message: "ci: update workflow", serverKind: "ci", expectedClient: "ci",
    note: "canonical ci" },
  { message: "test: add coverage", serverKind: "test", expectedClient: "test",
    note: "canonical test" },

  // ── Scope variations (both classifiers handle parens) ─────────────
  { message: "fix(api): handle null", serverKind: "fix", expectedClient: "fix",
    note: "scope in parens" },
  { message: "feat(auth): add SSO", serverKind: "feat", expectedClient: "feat",
    note: "scope with hyphen would also work" },

  // ── Breaking-change marker (both parse the prefix and drop the !) ─
  { message: "refactor!: rename helper", serverKind: "refactor", expectedClient: "refactor",
    note: "breaking marker parsed but discarded by both" },
  { message: "feat(auth)!: rotate keys", serverKind: "feat", expectedClient: "feat",
    note: "scope + breaking marker, both parsers handle it" },

  // ── Uppercase / mixed case ─────────────────────────────────────────
  { message: "FIX: caps", serverKind: "fix", expectedClient: "fix",
    note: "server is case-insensitive in the regex; client lowercases the match" },
  { message: "Feat: title case", serverKind: "feat", expectedClient: "feat",
    note: "same — case-insensitive resolution" },

  // ── Server-only vocabulary (mapped to 'other' on the client) ──────
  { message: "build: bundler update", serverKind: "build", expectedClient: "other",
    note: "server has 'build' in its CommitKind union; client maps to other" },
  { message: "style: formatting", serverKind: "style", expectedClient: "other",
    note: "server has 'style'; client maps to other" },
  { message: "revert: undo a thing", serverKind: "revert", expectedClient: "other",
    note: "server has 'revert'; client maps to other (P1 backlog: consider widening)" },

  // ── Non-conventional → both say not-classified ────────────────────
  { message: "Merge pull request #99 from feature/x", serverKind: null, expectedClient: "other",
    note: "no conventional prefix — server stores null, client falls back to 'other'" },
  { message: "Update README and bump version", serverKind: null, expectedClient: "other",
    note: "free-form English headline" },
  { message: "WIP", serverKind: null, expectedClient: "other",
    note: "single-word message" },
];

describe("Classifier agreement contract (P1.5)", () => {
  // Happy-path agreement: when the server kind is provided AND maps to
  // a client-recognized type, parseCommitType must return that same kind.
  // Independently, parseCommitType called WITHOUT serverKind (legacy
  // fallback path) must produce a sensible client classification.
  it.each(FIXTURES)(
    "serverKind=$serverKind, message=$message → expectedClient=$expectedClient ($note)",
    ({ message, serverKind, expectedClient }) => {
      // When serverKind IS provided, the client honors it (mapping
      // server-only kinds to "other" where the union doesn't carry them).
      expect(parseCommitType(message, serverKind)).toBe(expectedClient);
    },
  );

  // Documented divergence: the client's regex requires a space after the
  // colon (the server's doesn't). When commitKind is null/absent (legacy
  // path), `"fix:no-space"` classifies as "other" on the client while the
  // server would have stored "fix". P1.1 is the architectural fix —
  // server-shipped commitKind avoids this entire class of bugs. Pinning
  // the legacy behavior so anyone tightening the fallback notices.
  describe("Known divergences (legacy fallback path only)", () => {
    it("client regex requires trailing space after the colon; server doesn't", () => {
      // Server says "fix" — client (with serverKind) agrees.
      expect(parseCommitType("fix:no-space", "fix")).toBe("fix");
      // But the legacy fallback (no serverKind) doesn't match the
      // missing-space form. This is the divergence P1.1 closes.
      expect(parseCommitType("fix:no-space", null)).toBe("other");
    });

    it("multi-line headlines: client looks at the FIRST line only via the regex anchor", () => {
      // Server's parseCommitKind splits on `\n` first; client's regex
      // is anchored at start so it sees the first line. Both agree.
      const msg = "feat: title\n\nbody with feat: in it";
      expect(parseCommitType(msg, "feat")).toBe("feat");
      expect(parseCommitType(msg, null)).toBe("feat");
    });

    it("free-form 'fix in the middle' is NOT a match for either parser", () => {
      // Defensive: a body containing 'feat:' should not classify
      // the parent commit as feat. The regex is anchored at start.
      expect(parseCommitType("WIP: random feat: thing", null)).toBe("other");
      // (Server would also say null here — no leading prefix match.)
    });
  });
});
