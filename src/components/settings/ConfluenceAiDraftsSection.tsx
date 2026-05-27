import { Loader2, Lock } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { useLlmFeatures, useUpdateLlmFeatures } from "@/hooks/useLlmFeatures";
import { useMe } from "@/hooks/useMe";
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
  const { data: me } = useMe();
  const { toast } = useToast();

  const docBodyToLLM = data?.docBodyToLLM ?? false;
  // S2.5 — consent toggles are Owner-only (backend enforces via
  // requireRole). Non-Owners see read-only state so they still know
  // whether AI drafts are enabled in this org.
  const isOwner = me?.membership?.role === "Owner";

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
            Let AntAtlas draft suggested updates for stale pages. With this
            on, page content is used to generate the draft. Nothing leaves
            without this setting, and every draft waits for human review —
            AntAtlas never publishes on its own.
          </div>
        </div>
        <div className="flex flex-shrink-0 items-center gap-2 pt-0.5">
          {isLoading ? (
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
          ) : isOwner ? (
            <Switch
              aria-label="Allow page content to be used for AI-drafted suggestions"
              checked={docBodyToLLM}
              onCheckedChange={handleToggle}
              disabled={updateMutation.isPending}
            />
          ) : (
            <span
              data-testid="ai-drafts-readonly"
              className="inline-flex items-center gap-1 rounded border border-border bg-surface-subtle px-1.5 py-0.5 text-2xs text-muted-foreground"
              title="Owner-only. Ask an Owner to toggle this in Settings."
            >
              <Lock className="h-3 w-3" />
              {docBodyToLLM ? "On" : "Off"}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
