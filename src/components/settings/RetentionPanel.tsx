import { useEffect, useState } from "react";
import { Loader2, RotateCcw, Database, Clock } from "lucide-react";
import {
  useFreshnessConfig,
  useUpdateFreshnessConfig,
  type FreshnessConfigShape,
  type FreshnessConfigUpdate,
} from "@/hooks/useFreshnessConfig";
import { useToast } from "@/hooks/use-toast";

// P3.A.4 — Settings → Data retention card.
//
// Per-table TTLs that the nightly reaper (P2.7) applies. The reaper runs
// at 03:00 UTC daily; this panel shows the configured retention and lets
// the org override per-table. MatchDecisionLog defaults to "indefinite"
// (compliance) — only an explicit positive integer enables deletion.
//
// We don't surface a "last reaper run / rows deleted" history here because
// the worker doesn't persist sweep history yet (see P3 backlog memory).
// The card is informational + write-only for now.

type RetentionField =
  | "retainRepoChangeEventDays"
  | "retainTrailEventDays"
  | "retainSourceFetchAuditDays"
  | "retainMatchDecisionLogDays";

interface RetentionRow {
  field: RetentionField;
  label: string;
  description: string;
}

const ROWS: RetentionRow[] = [
  {
    field: "retainRepoChangeEventDays",
    label: "Code change events",
    description: "Per-commit events that drive freshness. Older events stop counting toward drift after the cutoff.",
  },
  {
    field: "retainTrailEventDays",
    label: "PR trails",
    description: "Per-merge blast-radius records (which docs were affected by which PR).",
  },
  {
    field: "retainSourceFetchAuditDays",
    label: "Source-fetch audit",
    description: "Customer-visible record of every raw-content read (every withEphemeralFetch call).",
  },
  {
    field: "retainMatchDecisionLogDays",
    label: "Match decision log",
    description: "Audit trail of every link decision (auto-link, reject, edit). Default: kept indefinitely.",
  },
];

export function RetentionPanel() {
  const { data, isLoading } = useFreshnessConfig();
  const update = useUpdateFreshnessConfig();
  const { toast } = useToast();

  // Mirror approach from FreshnessTuningPanel: local draft synced from
  // server unless a write is in flight.
  const [draft, setDraft] = useState<Pick<FreshnessConfigShape, RetentionField> | null>(null);

  useEffect(() => {
    if (!data) return;
    if (update.isPending) return;
    setDraft({
      retainRepoChangeEventDays: data.resolved.retainRepoChangeEventDays,
      retainTrailEventDays: data.resolved.retainTrailEventDays,
      retainSourceFetchAuditDays: data.resolved.retainSourceFetchAuditDays,
      retainMatchDecisionLogDays: data.resolved.retainMatchDecisionLogDays,
    });
  }, [data, update.isPending]);

  if (isLoading || !data || !draft) {
    return (
      <section className="rounded-lg border border-border bg-card">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold text-foreground">Data retention</h2>
        </div>
        <div className="px-4 py-6 flex items-center justify-center text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
        </div>
      </section>
    );
  }

  const isOverridden = (field: RetentionField): boolean => data.overrides[field] !== null;

  const submit = (patch: FreshnessConfigUpdate) => {
    update.mutate(patch, {
      onError: () => toast({ title: "Couldn't save retention config", variant: "destructive" }),
    });
  };

  const handleChange = (field: RetentionField, raw: string) => {
    const trimmed = raw.trim();
    // Empty input on MatchDecisionLog reverts to indefinite.
    if (trimmed === "") {
      setDraft({ ...draft, [field]: data.defaults[field] });
      submit({ [field]: null });
      return;
    }
    const n = parseInt(trimmed, 10);
    if (!Number.isFinite(n) || n <= 0) return;       // ignore invalid
    setDraft({ ...draft, [field]: n });
    submit({ [field]: n });
  };

  const handleReset = (field: RetentionField) => {
    setDraft({ ...draft, [field]: data.defaults[field] });
    submit({ [field]: null });
  };

  return (
    <section className="rounded-lg border border-border bg-card">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
          <Database className="h-3.5 w-3.5 text-muted-foreground" />
          Data retention
        </h2>
        <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1.5">
          <Clock className="h-3 w-3" />
          Reaper runs nightly at 03:00 UTC. Override changes apply on the next sweep.
        </p>
      </div>

      <div className="divide-y divide-border">
        {ROWS.map((row) => {
          const value = draft[row.field];
          const def = data.defaults[row.field];
          const overridden = isOverridden(row.field);
          const displayValue = value === null ? "" : String(value);

          return (
            <div key={row.field} className="px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="text-sm text-foreground">{row.label}</div>
                  <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{row.description}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="number"
                    min={1}
                    step={1}
                    value={displayValue}
                    placeholder={def === null ? "∞" : String(def)}
                    onChange={(e) => handleChange(row.field, e.target.value)}
                    className="w-20 rounded border border-border bg-background px-2 py-1 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-accent"
                  />
                  <span className="text-2xs text-muted-foreground w-8">days</span>
                  <button
                    type="button"
                    onClick={() => handleReset(row.field)}
                    disabled={!overridden}
                    title={
                      overridden
                        ? `Reset to ${def === null ? "indefinite" : `${def} days`}`
                        : `Default ${def === null ? "indefinite" : `${def} days`}`
                    }
                    className="rounded p-1 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:opacity-30 disabled:hover:bg-transparent"
                  >
                    <RotateCcw className="h-3 w-3" />
                  </button>
                </div>
              </div>
              <div className="mt-1 text-2xs text-muted-foreground/80">
                {overridden ? (
                  <span className="text-warning-foreground">Custom</span>
                ) : def === null ? (
                  <span>Default: kept indefinitely</span>
                ) : (
                  <span>Default: {def} days</span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {update.isPending && (
        <div className="border-t border-border px-4 py-2 text-2xs text-muted-foreground text-right">
          Saving…
        </div>
      )}
    </section>
  );
}
