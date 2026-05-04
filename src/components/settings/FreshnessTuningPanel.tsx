import { useEffect, useState } from "react";
import { Loader2, RotateCcw, AlertTriangle } from "lucide-react";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  useFreshnessConfig,
  useUpdateFreshnessConfig,
  type FileCategory,
} from "@/hooks/useFreshnessConfig";
import { useToast } from "@/hooks/use-toast";

// P3.A.1 — Settings → Freshness tuning panel.
//
// One panel covers four backend overrides (P2.4 categoryWeights, P2.5
// relevanceThreshold, P2.6 driftingMaxDays, P2.10 noLLMMode). Each
// control:
//   • shows "default = X" inline so users see what they're departing from
//   • debounces writes 600ms (sliders fire too fast for per-tick PUTs)
//   • supports an explicit "reset to default" affordance per field
//
// We DELIBERATELY do not block the UI on the PUT response — sliders
// stay responsive, the resolved value re-fetches in the background.
// A failed PUT toasts; the user can retry.

const CATEGORY_LABELS: Record<FileCategory, string> = {
  api: "API",
  schema: "Schema",
  doc: "Docs",
  other: "Other",
  config: "Config",
  infra: "Infra",
  test: "Tests",
};

const CATEGORY_ORDER: FileCategory[] = ["api", "schema", "doc", "config", "infra", "other", "test"];

const DEBOUNCE_MS = 600;

export function FreshnessTuningPanel() {
  const { data, isLoading, error, refetch } = useFreshnessConfig();
  const update = useUpdateFreshnessConfig();
  const { toast } = useToast();

  // Local state mirrors the resolved config so sliders feel instant. We
  // sync from the server state whenever the query refreshes — but only
  // when no edit is in flight (otherwise an in-progress PUT would clobber
  // the user's current drag).
  const [draft, setDraft] = useState<{
    categoryWeights: Record<FileCategory, number>;
    relevanceThreshold: number;
    driftingMaxDays: number;
    noLLMMode: boolean;
  } | null>(null);

  useEffect(() => {
    if (!data) return;
    if (update.isPending) return;
    setDraft({
      categoryWeights: data.resolved.categoryWeights,
      relevanceThreshold: data.resolved.relevanceThreshold,
      driftingMaxDays: data.resolved.driftingMaxDays,
      noLLMMode: data.resolved.noLLMMode,
    });
  }, [data, update.isPending]);

  const flush = useDebouncedCallback((payload: Parameters<typeof update.mutate>[0]) => {
    update.mutate(payload, {
      onError: () => toast({ title: "Couldn't save freshness config", variant: "destructive" }),
    });
  }, DEBOUNCE_MS);

  // Loading state — only fires on the very first fetch. Once we have data
  // (or an error) we exit this branch even if a refetch is later in flight.
  if (isLoading) {
    return (
      <section className="rounded-lg border border-border bg-card">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold text-foreground">Freshness tuning</h2>
        </div>
        <div className="px-4 py-6 flex items-center justify-center text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
        </div>
      </section>
    );
  }

  // Error state — surface what went wrong + a retry button so the user
  // isn't trapped on a forever-spinner. Most common cause in dev: the API
  // is down or a deploy is missing the freshness-config endpoint.
  if (error || !data || !draft) {
    const message = error instanceof Error ? error.message : "Failed to load freshness config";
    return (
      <section className="rounded-lg border border-border bg-card">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 text-warning-foreground" />
            Freshness tuning
          </h2>
        </div>
        <div className="px-4 py-4 space-y-2">
          <p className="text-xs text-muted-foreground leading-relaxed">
            Couldn't load the current configuration. The defaults are still applied
            server-side; you can retry below.
          </p>
          <p className="text-2xs font-mono text-warning-foreground">{message}</p>
          <button
            type="button"
            onClick={() => refetch()}
            className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted transition-colors"
          >
            Retry
          </button>
        </div>
      </section>
    );
  }

  const overrides = data.overrides;
  const isOverridden = (field: keyof typeof overrides): boolean => {
    if (field === "categoryWeights") return overrides.categoryWeights !== null;
    if (field === "noLLMMode") return overrides.noLLMMode === true;
    return overrides[field] !== null;
  };
  const hasCategoryOverride = (cat: FileCategory): boolean =>
    overrides.categoryWeights !== null && cat in overrides.categoryWeights;

  const setCategoryWeight = (cat: FileCategory, value: number) => {
    setDraft({ ...draft, categoryWeights: { ...draft.categoryWeights, [cat]: value } });
    // Build the partial override map: include every category the user has
    // ever explicitly touched, plus the current change. Categories the
    // user hasn't touched stay unset → fall back to the shared default.
    const nextOverride: Partial<Record<FileCategory, number>> = {
      ...(overrides.categoryWeights ?? {}),
      [cat]: value,
    };
    flush({ categoryWeights: nextOverride });
  };

  const resetCategoryWeight = (cat: FileCategory) => {
    const next = { ...(overrides.categoryWeights ?? {}) } as Record<string, number>;
    delete next[cat];
    setDraft({ ...draft, categoryWeights: { ...draft.categoryWeights, [cat]: data.defaults.categoryWeights[cat] } });
    flush({ categoryWeights: Object.keys(next).length > 0 ? next : null });
  };

  return (
    <section className="rounded-lg border border-border bg-card">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-semibold text-foreground">Freshness tuning</h2>
        <p className="text-xs text-muted-foreground mt-0.5">
          How much each kind of code change should weigh against doc freshness. Defaults work for most teams — adjust only if you see false positives or misses.
        </p>
      </div>

      <div className="px-4 py-4 space-y-5">
        {/* Category weights — a row per category. */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <div className="text-sm text-foreground">Category weights</div>
            <span className="text-2xs text-muted-foreground">
              {isOverridden("categoryWeights") ? "Custom" : "Using defaults"}
            </span>
          </div>
          <div className="space-y-3">
            {CATEGORY_ORDER.map((cat) => {
              const value = draft.categoryWeights[cat];
              const def = data.defaults.categoryWeights[cat];
              const overridden = hasCategoryOverride(cat);
              return (
                <div key={cat} className="grid grid-cols-[80px_1fr_60px_auto] items-center gap-3">
                  <span className="text-xs text-foreground">{CATEGORY_LABELS[cat]}</span>
                  <Slider
                    value={[value]}
                    min={0}
                    max={1}
                    step={0.05}
                    onValueChange={(v) => setCategoryWeight(cat, v[0]!)}
                  />
                  <span className="text-xs font-mono tabular-nums text-foreground">
                    {value.toFixed(2)}
                  </span>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-block">
                        <button
                          type="button"
                          onClick={() => resetCategoryWeight(cat)}
                          disabled={!overridden}
                          className="rounded p-1 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:opacity-30 disabled:hover:bg-transparent"
                        >
                          <RotateCcw className="h-3 w-3" />
                        </button>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="max-w-xs text-xs">
                      {overridden ? `Reset to default (${def.toFixed(2)})` : `Default ${def.toFixed(2)}`}
                    </TooltipContent>
                  </Tooltip>
                </div>
              );
            })}
          </div>
        </div>

        {/* Relevance threshold */}
        <ScalarRow
          label="Relevance threshold"
          help="A code change must reach this weight to count toward drift. Higher = fewer false-positives, more missed drift."
          value={draft.relevanceThreshold}
          defaultValue={data.defaults.relevanceThreshold}
          overridden={isOverridden("relevanceThreshold")}
          format={(v) => v.toFixed(2)}
          slider={{ min: 0, max: 1, step: 0.05 }}
          onChange={(v) => {
            setDraft({ ...draft, relevanceThreshold: v });
            flush({ relevanceThreshold: v });
          }}
          onReset={() => {
            setDraft({ ...draft, relevanceThreshold: data.defaults.relevanceThreshold });
            flush({ relevanceThreshold: null });
          }}
        />

        {/* Drifting window */}
        <ScalarRow
          label="Drifting window (days)"
          help="A drift older than this becomes 'stale'. Shorter = sooner escalation; longer = more patience for in-progress doc updates."
          value={draft.driftingMaxDays}
          defaultValue={data.defaults.driftingMaxDays}
          overridden={isOverridden("driftingMaxDays")}
          format={(v) => `${v}d`}
          slider={{ min: 1, max: 90, step: 1 }}
          onChange={(v) => {
            setDraft({ ...draft, driftingMaxDays: v });
            flush({ driftingMaxDays: v });
          }}
          onReset={() => {
            setDraft({ ...draft, driftingMaxDays: data.defaults.driftingMaxDays });
            flush({ driftingMaxDays: null });
          }}
        />

        {/* No-LLM mode */}
        <div className="border-t border-border pt-4">
          <div className="flex items-start justify-between gap-4">
            <div className="flex-1">
              <div className="flex items-center gap-2">
                <span className="text-sm text-foreground">Disable LLM features (deterministic-only)</span>
                {draft.noLLMMode && (
                  <span className="inline-flex items-center gap-1 rounded bg-warning/10 px-1.5 py-0.5 text-2xs font-medium text-warning-foreground">
                    <AlertTriangle className="h-2.5 w-2.5" />
                    Active
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                When enabled: doc-code linking runs deterministic-only (no Claude fallback for
                low-coverage pages), freshness skips the change-summary write-up, and doc
                generation is refused with a clear error. Freshness state itself stays accurate —
                it's computed deterministically.
              </p>
            </div>
            <Switch
              checked={draft.noLLMMode}
              onCheckedChange={(checked) => {
                setDraft({ ...draft, noLLMMode: checked });
                flush({ noLLMMode: checked });
              }}
            />
          </div>
        </div>

        {update.isPending && (
          <div className="text-2xs text-muted-foreground text-right">Saving…</div>
        )}
      </div>
    </section>
  );
}

interface ScalarRowProps {
  label: string;
  help: string;
  value: number;
  defaultValue: number;
  overridden: boolean;
  format: (v: number) => string;
  slider: { min: number; max: number; step: number };
  onChange: (v: number) => void;
  onReset: () => void;
}

function ScalarRow({
  label,
  help,
  value,
  defaultValue,
  overridden,
  format,
  slider,
  onChange,
  onReset,
}: ScalarRowProps) {
  return (
    <div className="border-t border-border pt-4">
      <div className="flex items-center justify-between mb-1">
        <span className="text-sm text-foreground">{label}</span>
        <span className="text-2xs text-muted-foreground">
          {overridden ? "Custom" : `Default ${format(defaultValue)}`}
        </span>
      </div>
      <p className="text-xs text-muted-foreground mb-2 leading-relaxed">{help}</p>
      <div className="grid grid-cols-[1fr_60px_auto] items-center gap-3">
        <Slider
          value={[value]}
          min={slider.min}
          max={slider.max}
          step={slider.step}
          onValueChange={(v) => onChange(v[0]!)}
        />
        <span className="text-xs font-mono tabular-nums text-foreground">{format(value)}</span>
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-block">
              <button
                type="button"
                onClick={onReset}
                disabled={!overridden}
                className="rounded p-1 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:opacity-30 disabled:hover:bg-transparent"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            </span>
          </TooltipTrigger>
          <TooltipContent side="top" className="max-w-xs text-xs">
            {overridden ? `Reset to default (${format(defaultValue)})` : "Already default"}
          </TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}

// Lightweight debounce — the same `flush` ref is reused across renders so
// rapid slider drags coalesce into one PUT, not 30. We don't import lodash
// for one helper.
function useDebouncedCallback<TArgs extends unknown[]>(
  fn: (...args: TArgs) => void,
  delayMs: number,
): (...args: TArgs) => void {
  const [, setTick] = useState(0);
  const ref = useState(() => ({ timer: null as ReturnType<typeof setTimeout> | null, fn }))[0];
  ref.fn = fn;
  // Force re-render so React doesn't garbage-collect the closure.
  useEffect(() => () => { if (ref.timer) clearTimeout(ref.timer); }, [ref]);
  return (...args: TArgs) => {
    if (ref.timer) clearTimeout(ref.timer);
    ref.timer = setTimeout(() => {
      ref.fn(...args);
      setTick((t) => t + 1);
    }, delayMs);
  };
}
