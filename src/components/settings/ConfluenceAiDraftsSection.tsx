import { Loader2 } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { useLlmFeatures, useUpdateLlmFeatures } from "@/hooks/useLlmFeatures";
import { useToast } from "@/hooks/use-toast";

// D1 — AI-drafted suggestions consent section. Mounts under the Confluence
// integration row when connected. The toggle controls docBodyToLLM, a
// separate consent class from noLLMMode. The copy explicitly names "doc
// body" + "Anthropic Claude" so the trust message stays honest — see
// system design memo §2 for why this can't be folded into noLLMMode.
//
// Note: hourly drafter budget (Win #23) lives on its own panel in
// Advanced settings (see DrafterBudgetPanel). Kept separate so this
// card stays focused on the trust-gate question ("can we send bodies?")
// and doesn't conflate consent with usage limits.
export function ConfluenceAiDraftsSection() {
  const { data, isLoading } = useLlmFeatures();
  const updateMutation = useUpdateLlmFeatures();
  const { toast } = useToast();

  const docBodyToLLM = data?.docBodyToLLM ?? false;
  const maxBodyBytes = data?.drafterMaxBodyBytes ?? 100000;
  // K3 — convert bytes to KB for display. Operators set this via API
  // today (PUT /api/v1/settings/llm-features); the card surfaces the
  // current value read-only so the trust message stays accurate
  // ("we'll send up to X KB of doc body, not more").
  const maxBodyKB = Math.round(maxBodyBytes / 1000);

  const handleToggle = (next: boolean) => {
    updateMutation.mutate(
      { docBodyToLLM: next },
      {
        onError: () => {
          toast({
            title: "Failed to update AI drafts setting",
            variant: "destructive",
          });
        },
      },
    );
  };

  return (
    <div className="border-t border-border px-4 py-3 text-xs">
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="font-medium text-foreground text-sm">
            AI-drafted update suggestions
          </div>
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
    </div>
  );
}
