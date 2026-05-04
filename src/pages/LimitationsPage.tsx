import { Info } from "lucide-react";

// P1.4e — customer-facing transparency page.
//
// Honest enumeration of what the freshness algorithm cannot detect today.
// Source: §8 of the freshness decision-logic memory. Linked from the
// freshness dashboard footer so a reviewer who's confused by a "fresh"
// state can see whether their case is a known limitation.

interface Limitation {
  title: string;
  detail: string;
  status: "by-design";
}

const LIMITATIONS: Limitation[] = [
  {
    title: "Behavior-only changes that preserve the contract",
    detail:
      "If your handler changes its internal logic without changing the API surface (paths, params, response shapes, auth, schemas), AntAtlas will not flag the doc. We track contracts, not implementation behavior.",
    status: "by-design",
  },
  {
    title: "Cross-repo schema breakage",
    detail:
      "If repository A defines a type or schema that repository B's docs reference, a change in A is not picked up as drift in B's doc. Cross-repo dependency tracking would require building and maintaining a graph of inter-repo type imports and is currently unsupported.",
    status: "by-design",
  },
  {
    title: "Renamed concepts and terminology drift",
    detail:
      "If your team renames a concept (e.g. \"workspace\" → \"project\") without changing API names, AntAtlas will not detect that the doc's vocabulary is out of date. Catching this requires NLP we don't trust as a source of truth.",
    status: "by-design",
  },
  {
    title: "Documentation that promises features that don't exist yet",
    detail:
      "AntAtlas only looks code → docs, not docs → code. We won't tell you that a doc describes an endpoint that was never built.",
    status: "by-design",
  },
  {
    title: "Repos without an OpenAPI / AsyncAPI spec",
    detail:
      "Without a spec, AntAtlas can't detect contract-level breaking changes (e.g. removed endpoints, response-shape or auth changes) cleanly. File-level signals still drive drift, but the precision is lower.",
    status: "by-design",
  },
  {
    title: "Wrong-repo doc-code match",
    detail:
      "If the engine confidently links a Confluence doc to a repository it doesn't actually describe, freshness is computed against unrelated changes. The Review queue surfaces every match for human ratification — confirming or rejecting it locks the link as the source of truth.",
    status: "by-design",
  },
  {
    title: "Comment-only and formatting edits in API files",
    detail:
      "Edits that touch an API-classified file but only change comments, whitespace, or import order still count as code changes against the doc. A doc may briefly flicker into \"drifting\" until a subsequent ingest with no spec change clears the noise. Tune category weights or the relevance threshold in Settings → Freshness tuning to suppress.",
    status: "by-design",
  },
];

const STATUS_COPY: Record<Limitation["status"], { label: string; tone: string }> = {
  "by-design": {
    label: "By design",
    tone: "border-border bg-surface-subtle text-muted-foreground",
  },
};

export default function LimitationsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold">What AntAtlas does not detect</h1>
        <p className="text-muted-foreground">
          AntAtlas is deterministic about what it surfaces. If a doc is marked{" "}
          <strong>fresh</strong> but you suspect drift, your case might fall into
          one of these known limitations. We list them honestly so you can know
          what you're getting and what you still need a human review process for.
        </p>
      </header>

      <div className="rounded-md border border-border bg-surface-subtle/50 p-3 text-sm flex items-start gap-2">
        <Info aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
        <p className="text-muted-foreground">
          The freshness algorithm relies on{" "}
          <a
            className="underline hover:text-foreground"
            href="https://github.com/anthropics"
            target="_blank"
            rel="noopener noreferrer"
          >
            deterministic signals
          </a>
          : commit metadata, classified file paths, and parsed spec changes.
          We never use LLM output as ground truth for whether a doc is stale.
        </p>
      </div>

      <ul className="space-y-3">
        {LIMITATIONS.map((lim) => (
          <li key={lim.title} className="rounded-md border border-border p-4">
            <div className="flex flex-wrap items-baseline gap-2">
              <h2 className="text-base font-medium">{lim.title}</h2>
              <span
                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs ${STATUS_COPY[lim.status].tone}`}
              >
                {STATUS_COPY[lim.status].label}
              </span>
            </div>
            <p className="mt-2 text-sm text-muted-foreground">{lim.detail}</p>
          </li>
        ))}
      </ul>

      <footer className="text-xs text-muted-foreground italic">
        Last reviewed 2026-05-04. If you hit a limitation that's not listed
        here, please file it with the AntAtlas team — we'd rather expand this
        list than have a customer wonder why their doc isn't surfaced.
      </footer>
    </div>
  );
}
