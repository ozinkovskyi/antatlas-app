import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { useLlmFeatures, useUpdateLlmFeatures } from "@/hooks/useLlmFeatures";
import { useToast } from "@/hooks/use-toast";

// Win #23 — sentinel mirrored from the API (BUDGET_UNLIMITED_SENTINEL).
// Any stored budget >= this value renders as "Unlimited" in the UI and
// the input field is disabled. The sentinel-as-storage approach avoids
// adding a separate `drafterBudgetEnabled` boolean to the schema while
// preserving "user can turn it off" semantics.
const BUDGET_UNLIMITED_SENTINEL = 2_000_000_000;
const BUDGET_DEFAULT = 10_000;
const BUDGET_INPUT_MIN = 100;
const BUDGET_INPUT_MAX = 1_000_000;

// D1 — AI-drafted suggestions consent section. Mounts under the Confluence
// integration row when connected. The toggle controls docBodyToLLM, a
// separate consent class from noLLMMode. The copy explicitly names "doc
// body" + "Anthropic Claude" so the trust message stays honest — see
// system design memo §2 for why this can't be folded into noLLMMode.
//
// Win #23 — extended with an Advanced sub-section that lets operators
// configure the hourly drafter budget (Unlimited / Limit N tokens). The
// "Unlimited" toggle writes BUDGET_UNLIMITED_SENTINEL to the same
// column the drafter already reads; no orchestrator change required.
export function ConfluenceAiDraftsSection() {
  const { data, isLoading } = useLlmFeatures();
  const updateMutation = useUpdateLlmFeatures();
  const { toast } = useToast();

  const docBodyToLLM = data?.docBodyToLLM ?? false;
  const storedBudget = data?.drafterTokenBudgetPerHour ?? BUDGET_DEFAULT;
  const isUnlimited = storedBudget >= BUDGET_UNLIMITED_SENTINEL;
  const maxBodyBytes = data?.drafterMaxBodyBytes ?? 100000;
  const maxBodyKB = Math.round(maxBodyBytes / 1000);

  // Win #23 — local draft for the budget input. Diverges from the
  // server value only while the user is typing; reconciles on blur or
  // when the toggle flips. Keeps unsaved digits from clobbering each
  // other across refetches.
  const [draftBudget, setDraftBudget] = useState(() =>
    isUnlimited ? BUDGET_DEFAULT : storedBudget,
  );
  useEffect(() => {
    if (!isUnlimited) setDraftBudget(storedBudget);
  }, [storedBudget, isUnlimited]);

  const handleToggle = (next: boolean) => {
    updateMutation.mutate(
      { docBodyToLLM: next },
      {
        onError: () => {
          toast({ title: "Failed to update AI drafts setting", variant: "destructive" });
        },
      },
    );
  };

  // Win #23 — flip the "unlimited" mode. Sentinel value when on, the
  // current draft value (or default) when off.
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
    if (!Number.isInteger(draftBudget) || draftBudget < BUDGET_INPUT_MIN || draftBudget > BUDGET_INPUT_MAX) {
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

  return (
    <div className="border-t border-border px-4 py-3 text-xs">
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="font-medium text-foreground text-sm">AI-drafted update suggestions</div>
          <div className="mt-1 text-muted-foreground leading-relaxed">
            Allow AntAtlas to send the full doc body to Anthropic Claude when
            drafting suggested updates for stale pages. We never send content
            without this setting on, and we never auto-publish — every draft
            stays in Confluence as a draft revision until a human approves it.
          </div>
          <div className="mt-2 text-muted-foreground">
            Max page size:{" "}
            <span className="font-mono text-foreground" data-testid="drafter-max-body-kb">
              {maxBodyKB} KB
            </span>
          </div>
        </div>
        <div className="flex flex-shrink-0 items-center gap-2 pt-0.5">
          {isLoading ? (
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
          ) : (
            <Switch
              aria-label="Allow doc bodies to be sent to Claude for drafting"
              checked={docBodyToLLM}
              onCheckedChange={handleToggle}
              disabled={updateMutation.isPending}
            />
          )}
        </div>
      </div>

      {/* Win #23 — Advanced: hourly drafter budget. Defaults to 10K
          tokens/hour. Toggle "Unlimited" to skip the budget check
          entirely (writes a sentinel value the drafter treats as "no
          cap"). Editable numeric input when not unlimited. */}
      <div className="mt-3 border-t border-border/60 pt-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
            <div className="font-medium text-foreground text-xs">
              Hourly drafting budget
              <span className="ml-1.5 inline-block rounded bg-muted px-1 py-0 text-2xs font-normal text-muted-foreground">
                Advanced
              </span>
            </div>
            <div className="mt-1 text-muted-foreground leading-relaxed">
              Caps the number of Claude tokens the drafter can consume per
              hour for this org. When reached, new drafts abstain with
              "budget-exhausted" until the rolling window resets.
            </div>
            <div className="mt-2 flex items-center gap-2">
              <label className="text-2xs text-muted-foreground" htmlFor="drafter-budget-input">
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
                className="w-28 rounded border border-border bg-background px-2 py-1 text-2xs font-mono text-foreground disabled:opacity-50 disabled:cursor-not-allowed"
              />
              <span className="text-2xs text-muted-foreground">tokens / hour</span>
            </div>
          </div>
          <div className="flex flex-shrink-0 flex-col items-end gap-1 pt-0.5">
            <Switch
              aria-label="Unlimited drafter budget"
              data-testid="drafter-budget-unlimited"
              checked={isUnlimited}
              onCheckedChange={handleUnlimitedToggle}
              disabled={updateMutation.isPending || isLoading}
            />
            <span className="text-2xs text-muted-foreground">Unlimited</span>
          </div>
        </div>
      </div>
    </div>
  );
}
