import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { useLlmFeatures, useUpdateLlmFeatures } from "@/hooks/useLlmFeatures";
import { useToast } from "@/hooks/use-toast";

// Win #23 — Advanced panel for drafter usage limits.
//
// Mounts inside the Settings page's "Advanced settings" disclosure
// alongside FreshnessTuningPanel and RetentionPanel. Owns the hourly
// drafter token budget: an "Unlimited" switch + an editable numeric
// limit. When Unlimited is on, the backend stores a sentinel value
// (BUDGET_UNLIMITED_SENTINEL = 2_000_000_000) that trivially passes
// the drafter's `used < budget` check — no orchestrator change.
//
// Default 10K tokens/hour ≈ 20 drafter runs per hour at typical
// doc sizes. Raise when an org has many simultaneous stale
// transitions (mass-import, onboarding) and bill-shock isn't a
// concern (internal dogfood / pilot orgs).

const BUDGET_UNLIMITED_SENTINEL = 2_000_000_000;
const BUDGET_DEFAULT = 10_000;
const BUDGET_INPUT_MIN = 100;
const BUDGET_INPUT_MAX = 1_000_000;

// K3 — backend Zod bounds for drafterMaxBodyBytes: [10K, 500K]. UI
// accepts KB integers in [10, 500] and converts to bytes on commit.
const MAX_BODY_KB_DEFAULT = 100;
const MAX_BODY_KB_MIN = 10;
const MAX_BODY_KB_MAX = 500;

export function DrafterBudgetPanel() {
  const { data, isLoading } = useLlmFeatures();
  const updateMutation = useUpdateLlmFeatures();
  const { toast } = useToast();

  const storedBudget = data?.drafterTokenBudgetPerHour ?? BUDGET_DEFAULT;
  const isUnlimited = storedBudget >= BUDGET_UNLIMITED_SENTINEL;
  const storedMaxBodyKB = Math.round((data?.drafterMaxBodyBytes ?? MAX_BODY_KB_DEFAULT * 1000) / 1000);

  // Local draft for the numeric inputs. Diverges from the server value
  // only while the user is typing; reconciles on blur or when the
  // toggle flips. Prevents server refetches from clobbering unsaved
  // digits.
  const [draftBudget, setDraftBudget] = useState(() =>
    isUnlimited ? BUDGET_DEFAULT : storedBudget,
  );
  const [draftMaxBodyKB, setDraftMaxBodyKB] = useState(storedMaxBodyKB);
  useEffect(() => {
    if (!isUnlimited) setDraftBudget(storedBudget);
  }, [storedBudget, isUnlimited]);
  useEffect(() => {
    setDraftMaxBodyKB(storedMaxBodyKB);
  }, [storedMaxBodyKB]);

  const handleUnlimitedToggle = (next: boolean) => {
    const value = next ? BUDGET_UNLIMITED_SENTINEL : (draftBudget || BUDGET_DEFAULT);
    updateMutation.mutate(
      { drafterTokenBudgetPerHour: value },
      {
        onError: () => {
          toast({ title: "Failed to update drafting budget", variant: "destructive" });
        },
      },
    );
  };

  const commitBudget = () => {
    if (
      !Number.isInteger(draftBudget) ||
      draftBudget < BUDGET_INPUT_MIN ||
      draftBudget > BUDGET_INPUT_MAX
    ) {
      toast({
        title: `Budget must be an integer between ${BUDGET_INPUT_MIN.toLocaleString()} and ${BUDGET_INPUT_MAX.toLocaleString()}`,
        variant: "destructive",
      });
      setDraftBudget(isUnlimited ? BUDGET_DEFAULT : storedBudget);
      return;
    }
    if (draftBudget === storedBudget) return;
    updateMutation.mutate(
      { drafterTokenBudgetPerHour: draftBudget },
      {
        onError: () => {
          toast({ title: "Failed to update drafting budget", variant: "destructive" });
        },
      },
    );
  };

  const commitMaxBodyKB = () => {
    if (
      !Number.isInteger(draftMaxBodyKB) ||
      draftMaxBodyKB < MAX_BODY_KB_MIN ||
      draftMaxBodyKB > MAX_BODY_KB_MAX
    ) {
      toast({
        title: `Max page size must be between ${MAX_BODY_KB_MIN} and ${MAX_BODY_KB_MAX} KB`,
        variant: "destructive",
      });
      setDraftMaxBodyKB(storedMaxBodyKB);
      return;
    }
    if (draftMaxBodyKB === storedMaxBodyKB) return;
    updateMutation.mutate(
      { drafterMaxBodyBytes: draftMaxBodyKB * 1000 },
      {
        onError: () => {
          toast({ title: "Failed to update max page size", variant: "destructive" });
        },
      },
    );
  };

  return (
    <section
      className="rounded-lg border border-border bg-card"
      data-testid="drafter-budget-panel"
    >
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-semibold text-foreground">AI drafter usage limits</h2>
        <p className="text-xs text-muted-foreground mt-0.5">
          Caps the number of Claude tokens the drafter can consume per hour for this
          org. When reached, new drafts abstain with "budget-exhausted" until the
          rolling window resets. Switch to Unlimited for internal / pilot orgs
          where bill-shock isn't a concern.
        </p>
      </div>

      <div className="px-4 py-4 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
            <div className="text-sm text-foreground">Hourly drafting budget</div>
            <div className="mt-1 text-xs text-muted-foreground">
              Default 10,000 tokens/hour ≈ 20 drafter runs on typical pages.
            </div>
            <div className="mt-3 flex items-center gap-2">
              <label className="text-xs text-muted-foreground" htmlFor="drafter-budget-input">
                Limit:
              </label>
              <input
                id="drafter-budget-input"
                data-testid="drafter-budget-input"
                type="number"
                min={BUDGET_INPUT_MIN}
                max={BUDGET_INPUT_MAX}
                step={100}
                value={isUnlimited ? "" : draftBudget}
                disabled={isUnlimited || updateMutation.isPending || isLoading}
                onChange={(e) => setDraftBudget(Number.parseInt(e.target.value, 10) || 0)}
                onBlur={commitBudget}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    (e.target as HTMLInputElement).blur();
                  }
                }}
                placeholder={isUnlimited ? "Unlimited" : "10000"}
                className="w-32 rounded border border-border bg-background px-2 py-1 text-xs font-mono text-foreground disabled:opacity-50 disabled:cursor-not-allowed"
              />
              <span className="text-xs text-muted-foreground">tokens / hour</span>
            </div>
          </div>
          <div className="flex flex-shrink-0 flex-col items-end gap-1 pt-0.5">
            {isLoading ? (
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            ) : (
              <Switch
                aria-label="Unlimited drafter budget"
                data-testid="drafter-budget-unlimited"
                checked={isUnlimited}
                onCheckedChange={handleUnlimitedToggle}
                disabled={updateMutation.isPending}
              />
            )}
            <span className="text-2xs text-muted-foreground">Unlimited</span>
          </div>
        </div>

        {/* K3 — Max page size cap. Bytes on the wire; KB in the UI for
            readability. When a Confluence body exceeds this, the
            drafter abstains with "oversized" instead of paying Claude
            tokens for a doomed run. */}
        <div className="border-t border-border/60 pt-4">
          <div className="text-sm text-foreground">Max page size</div>
          <div className="mt-1 text-xs text-muted-foreground">
            Largest Confluence body the drafter will attempt. Pages above
            this cap abstain with "oversized". Default 100 KB.
          </div>
          <div className="mt-3 flex items-center gap-2">
            <label className="text-xs text-muted-foreground" htmlFor="drafter-max-body-input">
              Limit:
            </label>
            <input
              id="drafter-max-body-input"
              data-testid="drafter-max-body-input"
              type="number"
              min={MAX_BODY_KB_MIN}
              max={MAX_BODY_KB_MAX}
              step={10}
              value={draftMaxBodyKB}
              disabled={updateMutation.isPending || isLoading}
              onChange={(e) => setDraftMaxBodyKB(Number.parseInt(e.target.value, 10) || 0)}
              onBlur={commitMaxBodyKB}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  (e.target as HTMLInputElement).blur();
                }
              }}
              className="w-24 rounded border border-border bg-background px-2 py-1 text-xs font-mono text-foreground disabled:opacity-50 disabled:cursor-not-allowed"
            />
            <span className="text-xs text-muted-foreground">KB</span>
          </div>
        </div>
      </div>
    </section>
  );
}
