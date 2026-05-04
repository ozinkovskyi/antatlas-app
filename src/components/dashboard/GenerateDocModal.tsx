import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { BookOpen, ChevronDown, Loader2, AlertCircle } from "lucide-react";
import { useConfluenceSpaces, useGenerateDocs } from "@/hooks/useDocs";
import { useToast } from "@/hooks/use-toast";

// Extracted from FreshnessPage so both Freshness and the new Undocumented
// page can render the modal without duplicating the space-picker + submit
// flow. Pure UI; the caller decides which serviceNodeId to generate for.

interface GenerateDocModalProps {
  serviceNodeId: string;
  repoName: string;
  onClose: () => void;
}

export default function GenerateDocModal({
  serviceNodeId,
  repoName,
  onClose,
}: GenerateDocModalProps) {
  const { data: spaces, isLoading: loadingSpaces } = useConfluenceSpaces();
  const generateDocs = useGenerateDocs();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [spaceId, setSpaceId] = useState("");
  const effectiveSpaceId = spaceId || spaces?.[0]?.id || "";

  const handleSubmit = async () => {
    if (!effectiveSpaceId) return;
    try {
      await generateDocs.mutateAsync({ spaceId: effectiveSpaceId, serviceNodeIds: [serviceNodeId] });
      qc.invalidateQueries({ queryKey: ["docs"] });
      qc.invalidateQueries({ queryKey: ["freshness", "undocumented"] });
      qc.invalidateQueries({ queryKey: ["freshness", "pages"] });
      toast({ title: "Generation started", description: `Draft page for ${repoName} will appear in Confluence shortly.` });
      onClose();
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      const message = (err as { message?: string })?.message;
      if (status === 409) {
        toast({ title: "Generation already in progress", description: "Wait for the current generation to finish.", variant: "destructive" });
      } else if (status === 400 && message?.includes("write")) {
        toast({ title: "Confluence write access required", description: "Reconnect Confluence in Settings.", variant: "destructive" });
      } else {
        toast({ title: "Failed to start generation", description: message ?? "Unknown error", variant: "destructive" });
      }
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="relative z-10 w-full max-w-sm rounded-xl border border-border bg-card shadow-xl">
        <div className="border-b border-border px-5 py-4">
          <h2 className="text-sm font-semibold text-foreground">Generate documentation</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Create a Confluence draft for <span className="font-medium text-foreground">{repoName}</span>
          </p>
        </div>
        <div className="px-5 py-4 space-y-4">
          <div>
            <label className="block text-xs font-medium text-foreground mb-1.5">Target space</label>
            {loadingSpaces ? (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…
              </div>
            ) : !spaces || spaces.length === 0 ? (
              <div className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                No Confluence spaces found. Sync Confluence first.
              </div>
            ) : (
              <div className="relative">
                <select
                  value={effectiveSpaceId}
                  onChange={(e) => setSpaceId(e.target.value)}
                  className="w-full appearance-none rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-accent pr-8"
                >
                  {spaces.map((s) => (
                    <option key={s.id} value={s.id}>{s.name} ({s.key})</option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              </div>
            )}
          </div>
          <div className="rounded-md border border-border bg-surface-subtle px-3 py-2">
            <p className="text-2xs text-muted-foreground leading-relaxed">
              Generates 11 sections (overview, architecture, tech stack, getting started, etc.) using AI analysis of the source code.
              Takes <strong className="text-foreground">~2 min</strong> per service. Page will be created as a <strong className="text-foreground">draft</strong>.
            </p>
          </div>
        </div>
        <div className="border-t border-border px-5 py-3 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={generateDocs.isPending}
            className="rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted transition-colors disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={generateDocs.isPending || !effectiveSpaceId || loadingSpaces || !spaces?.length}
            className="inline-flex items-center gap-2 rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-accent-foreground hover:opacity-90 transition-opacity disabled:opacity-50"
          >
            {generateDocs.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BookOpen className="h-3.5 w-3.5" />}
            {generateDocs.isPending ? "Starting…" : "Generate"}
          </button>
        </div>
      </div>
    </div>
  );
}
