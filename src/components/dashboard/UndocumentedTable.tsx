import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { BookOpen, CheckCircle2, AlertCircle, ExternalLink, Inbox, Search, RefreshCw, X } from "lucide-react";
import type { UndocumentedService } from "@/hooks/useFreshness";
import type { DocGeneration } from "@/hooks/useDocs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

interface UndocumentedTableProps {
  services: UndocumentedService[];
  generations: DocGeneration[];
  onGenerate: (service: UndocumentedService) => void;
  onRetry: (service: UndocumentedService, gen: DocGeneration) => void;
  // Item 2 — dismiss the row as out-of-scope. Optional so callers
  // that don't wire dismiss yet (tests, fixtures) can omit it; when
  // omitted, the dismiss icon is hidden.
  onDismiss?: (service: UndocumentedService) => void;
}

type GenStatus = "idle" | "pending" | "generating" | "created" | "failed" | "skipped";

function getGenStatus(service: UndocumentedService, generations: DocGeneration[]): { status: GenStatus; gen?: DocGeneration } {
  // Generation status only applies to repo rows. Space rows skip the
  // lookup (there's no "generate doc" flow for a space — they have an
  // "Open in Confluence" action instead).
  if (service.kind !== "repo") return { status: "idle" };
  // Match by serviceNodeId or by title pattern
  const gen = generations.find(
    (g) =>
      (g.serviceNodeId && g.serviceNodeId === service.serviceNodeId) ||
      g.title === service.name ||
      g.title.startsWith(service.name + " "),
  );
  if (!gen) return { status: "idle" };
  return { status: gen.status as GenStatus, gen };
}

const KIND_BADGE: Record<UndocumentedService["kind"], { label: string; className: string }> = {
  repo: { label: "Repo", className: "bg-blue-500/10 text-blue-500 border-blue-500/20" },
  space: { label: "Space", className: "bg-purple-500/10 text-purple-500 border-purple-500/20" },
  spec: { label: "Spec", className: "bg-amber-500/10 text-amber-500 border-amber-500/20" },
  service_node: { label: "Service", className: "bg-slate-500/10 text-slate-500 border-slate-500/20" },
};

const STATUS_BADGE: Record<GenStatus, { icon: React.ReactNode; label: string; className: string } | null> = {
  idle: null,
  pending: null,
  generating: null,
  created: { icon: <CheckCircle2 className="h-3 w-3" />, label: "Created", className: "text-success bg-success/10" },
  failed: { icon: <AlertCircle className="h-3 w-3" />, label: "Failed", className: "text-destructive bg-destructive/10" },
  skipped: { icon: <CheckCircle2 className="h-3 w-3" />, label: "Skipped", className: "text-muted-foreground bg-muted" },
};

const LANGUAGE_COLORS: Record<string, string> = {
  TypeScript: "bg-blue-500",
  JavaScript: "bg-yellow-400",
  Go: "bg-cyan-500",
  Python: "bg-green-500",
  Rust: "bg-orange-500",
  Java: "bg-red-500",
};

export default function UndocumentedTable({ services, generations, onGenerate, onRetry, onDismiss }: UndocumentedTableProps) {
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    if (!search) return services;
    const q = search.toLowerCase();
    return services.filter(
      (s) => s.name.toLowerCase().includes(q) || s.fullName.toLowerCase().includes(q),
    );
  }, [services, search]);

  const enriched = useMemo(
    () => filtered.map((s) => ({ service: s, ...getGenStatus(s, generations) })),
    [filtered, generations],
  );

  if (services.length === 0) {
    return (
      <div className="surface-card px-4 py-12 text-center">
        <CheckCircle2 className="h-6 w-6 text-success mx-auto mb-2" />
        <p className="text-sm font-medium text-foreground">No coverage gaps</p>
        <p className="text-xs text-muted-foreground mt-1">Every connected repo and Confluence space has at least one trusted doc-code link.</p>
      </div>
    );
  }

  return (
    <div className="surface-card overflow-hidden">
      {/* Search */}
      <div className="flex items-center gap-2 border-b border-border px-3" style={{ paddingBlock: "var(--density-card-py)" }}>
        <Search className="h-3.5 w-3.5 text-muted-foreground/50 shrink-0" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search coverage gaps…"
          className="flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground/40 focus:outline-none min-w-[120px]"
        />
        {search && (
          <button onClick={() => setSearch("")} className="text-2xs text-muted-foreground hover:text-foreground transition-colors">
            Clear
          </button>
        )}
      </div>

      {/* Header */}
      <div className="flex items-center gap-3 px-3 py-1.5 border-b border-border bg-surface-subtle text-2xs font-semibold text-text-secondary uppercase tracking-wider">
        <span className="w-16">Type</span>
        <span className="flex-1">Subject</span>
        <span className="w-24">Language</span>
        <span className="w-28">Status</span>
        <span className="w-40 text-right">Action</span>
        {/* Dismiss column — narrow, no header label (icon-only) */}
        {onDismiss && <span className="w-8" aria-hidden="true" />}
      </div>

      {/* Rows */}
      {enriched.length === 0 ? (
        <div className="px-3 py-12 text-center">
          <Search className="h-5 w-5 text-muted-foreground/30 mx-auto mb-2" />
          <span className="text-xs text-muted-foreground">No coverage gaps match your search</span>
        </div>
      ) : (
        <div className="divide-y divide-border">
          {enriched.map(({ service, status, gen }) => {
            const badge = STATUS_BADGE[status];
            const kindBadge = KIND_BADGE[service.kind];
            const langColor = LANGUAGE_COLORS[service.language ?? ""] ?? "bg-muted-foreground/30";
            const isSpace = service.kind === "space";

            return (
              <div
                key={`${service.kind}:${service.id}`}
                data-testid={`coverage-gap-row-${service.kind}-${service.id}`}
                className="flex items-center gap-3 px-3 hover:bg-muted/50 transition-colors"
                style={{ paddingBlock: "var(--density-card-py)" }}
              >
                {/* Type badge */}
                <div className="w-16">
                  <span
                    className={`inline-flex items-center rounded border px-1.5 py-0.5 text-2xs font-medium ${kindBadge.className}`}
                  >
                    {kindBadge.label}
                  </span>
                </div>

                {/* Subject info */}
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-foreground truncate">{service.name}</div>
                  <div className="text-2xs text-muted-foreground font-mono truncate">{service.fullName}</div>
                </div>

                {/* Language (only meaningful for repo rows) */}
                <div className="w-24">
                  {service.language ? (
                    <span className="inline-flex items-center gap-1.5 text-xs text-text-secondary">
                      <span className={`h-2 w-2 rounded-full ${langColor}`} />
                      {service.language}
                    </span>
                  ) : (
                    <span className="text-xs text-muted-foreground">—</span>
                  )}
                </div>

                {/* Status badge (only meaningful for repo rows; spaces have
                    no generation lifecycle) */}
                <div className="w-28">
                  {isSpace ? (
                    <span className="text-2xs text-muted-foreground">—</span>
                  ) : badge ? (
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-2xs font-medium ${badge.className}`}
                      title={status === "failed" && gen?.error ? gen.error : undefined}
                    >
                      {badge.icon}
                      {badge.label}
                    </span>
                  ) : (
                    <span className="text-2xs text-muted-foreground">No doc</span>
                  )}
                </div>

                {/* Action — kind-specific verb. Space rows split on
                    flavor: structural rows show "Open in Confluence";
                    triage_backlog rows deeplink to the Review queue
                    filtered to this space. The flavor distinction
                    fixes the cognitive collision a reviewer otherwise
                    hits — same root problem on Coverage gaps AND
                    Review queue with no relationship shown. */}
                <div className="w-40 flex justify-end">
                  {isSpace ? (
                    service.flavor === "triage_backlog" ? (
                      <Link
                        to={`/dashboard/review?status=unmapped&spaceId=${encodeURIComponent(service.id)}`}
                        data-testid={`coverage-gap-review-${service.id}`}
                        className="inline-flex items-center gap-1.5 rounded-md border border-accent/40 bg-accent/5 px-2.5 py-1 text-2xs font-medium text-accent hover:bg-accent/10 transition-colors"
                      >
                        <Inbox className="h-3 w-3" />
                        Review {service.pendingMatchCount ?? 0}
                      </Link>
                    ) : service.siteUrl && service.spaceKey ? (
                      <a
                        href={`${service.siteUrl}/wiki/spaces/${service.spaceKey}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-2xs font-medium text-muted-foreground hover:border-accent/40 hover:text-accent hover:bg-accent/5 transition-colors"
                      >
                        <ExternalLink className="h-3 w-3" />
                        Open in Confluence
                      </a>
                    ) : (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="inline-block">
                            <button
                              disabled
                              className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-2xs font-medium text-muted-foreground disabled:opacity-40 disabled:cursor-not-allowed pointer-events-none"
                            >
                              <ExternalLink className="h-3 w-3" />
                              Open in Confluence
                            </button>
                          </span>
                        </TooltipTrigger>
                        <TooltipContent side="top">
                          Confluence site not connected
                        </TooltipContent>
                      </Tooltip>
                    )
                  ) : status === "failed" ? (
                    <button
                      onClick={() => onRetry(service, gen!)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-destructive/30 px-2.5 py-1 text-2xs font-medium text-destructive hover:bg-destructive/5 transition-colors"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Retry
                    </button>
                  ) : status === "generating" || status === "pending" ? (
                    <div className="w-full space-y-1">
                      <div className="flex items-center justify-between text-2xs text-muted-foreground">
                        <span>{status === "pending" ? "Queued" : "Generating…"}</span>
                        <span>{gen?.progress ?? 0}%</span>
                      </div>
                      <div className="h-1 w-full rounded-full bg-muted overflow-hidden">
                        <div
                          className="h-full rounded-full bg-accent transition-[width] duration-500 ease-out"
                          style={{ width: `${gen?.progress ?? 0}%` }}
                        />
                      </div>
                    </div>
                  ) : status === "created" || status === "skipped" ? (
                    gen?.confluencePageId ? (
                      <span className="text-2xs text-success">Done</span>
                    ) : (
                      <span className="text-2xs text-success">Created</span>
                    )
                  ) : !service.serviceNodeId ? (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className="inline-block">
                          <button
                            disabled
                            className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-2xs font-medium text-muted-foreground hover:border-accent/40 hover:text-accent hover:bg-accent/5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed pointer-events-none"
                          >
                            <BookOpen className="h-3 w-3" />
                            Generate doc
                          </button>
                        </span>
                      </TooltipTrigger>
                      <TooltipContent side="top">
                        No service node found for this repo
                      </TooltipContent>
                    </Tooltip>
                  ) : (
                    <button
                      onClick={() => onGenerate(service)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-2xs font-medium text-muted-foreground hover:border-accent/40 hover:text-accent hover:bg-accent/5 transition-colors"
                    >
                      <BookOpen className="h-3 w-3" />
                      Generate doc
                    </button>
                  )}
                </div>

                {/* Dismiss — silences the row so it stops surfacing
                    here. Toast undo (wired by the page) gives the user
                    an out for misclicks. */}
                {onDismiss && (
                  <div className="w-8 flex justify-end">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => onDismiss(service)}
                          aria-label="Dismiss as out-of-scope"
                          data-testid={`coverage-gap-dismiss-${service.kind}-${service.id}`}
                          className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="top">
                        Dismiss as out-of-scope
                      </TooltipContent>
                    </Tooltip>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Footer summary — kind-agnostic count, with per-kind breakdown
          when more than one kind is in flight. */}
      <div className="border-t border-border px-3 bg-surface-subtle/30 text-2xs text-muted-foreground" style={{ paddingBlock: "var(--density-nav-py)" }}>
        {services.length} coverage {services.length === 1 ? "gap" : "gaps"}
        {(() => {
          const repos = services.filter((s) => s.kind === "repo").length;
          const spaces = services.filter((s) => s.kind === "space").length;
          if (repos > 0 && spaces > 0) {
            return (
              <span className="ml-2">
                · {repos} repo{repos === 1 ? "" : "s"} · {spaces} space{spaces === 1 ? "" : "s"}
              </span>
            );
          }
          return null;
        })()}
        {generations.filter((g) => g.status === "generating" || g.status === "pending").length > 0 && (
          <span className="ml-2 text-accent">
            · {generations.filter((g) => g.status === "generating" || g.status === "pending").length} generating
          </span>
        )}
      </div>
    </div>
  );
}
