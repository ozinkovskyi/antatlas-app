import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import UndocumentedTable from "@/components/dashboard/UndocumentedTable";
import GenerateDocModal from "@/components/dashboard/GenerateDocModal";
import {
  useUndocumentedServices,
  useDismissCoverageGap,
  useUndismissCoverageGap,
} from "@/hooks/useFreshness";
import type { UndocumentedService } from "@/hooks/useFreshness";
import { useGenerateDocs, useDocGenerations, type DocGeneration } from "@/hooks/useDocs";
import { useToast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";

// P3 — Undocumented as a top-level surface (Option D from the product
// analysis). Splits the action-oriented "generate doc for repos with no
// link" flow out of FreshnessPage's tab toggle into its own page so
// onboarding-stage customers find it immediately and so the Freshness
// page can stay purely observability.
//
// State that used to live on FreshnessPage that we own now:
//   • generation polling (3s when any pending/generating, 5s otherwise)
//   • visible-services filter (hides services whose generation finished
//     so the row disappears instead of lingering in "Created" state)
//   • generate-modal target + retry handler
//
// SummaryBar's "N undocumented" pill on FreshnessPage now deeplinks here
// via react-router; no shared state between pages.

export default function UndocumentedPage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const generateDocs = useGenerateDocs();
  const dismiss = useDismissCoverageGap();
  const undismiss = useUndismissCoverageGap();

  const { data: undocumentedServices } = useUndocumentedServices();
  const [generateTarget, setGenerateTarget] = useState<{
    serviceNodeId: string;
    repoName: string;
  } | null>(null);

  // Poll while any generation is active. Slow-poll (5s) otherwise so the
  // row count stays in sync as background workers complete jobs without
  // a user refresh.
  const { data: generations } = useDocGenerations({
    refetchInterval: (query) => {
      const gens = query.state.data;
      const hasActive = gens?.some(
        (g) => g.status === "pending" || g.status === "generating",
      );
      return hasActive ? 3000 : 5000;
    },
  });
  const generationList = generations ?? [];

  // When a generation transitions to "created" we invalidate freshness so
  // the new doc shows up on the Freshness page. Match the behaviour the
  // old FreshnessPage had — without it, a user generating from here
  // would see the new doc only after a manual refresh.
  const prevGenerationsRef = useRef<DocGeneration[]>([]);
  useEffect(() => {
    const prev = prevGenerationsRef.current;
    const current = generations ?? [];
    const justCreated = current.some(
      (g) =>
        g.status === "created" &&
        prev.find((p) => p.id === g.id)?.status !== "created",
    );
    if (justCreated) {
      qc.invalidateQueries({ queryKey: ["freshness"] });
    }
    prevGenerationsRef.current = current;
  }, [generations, qc]);

  // Hide repo gaps whose generation has finished so the row count drops
  // immediately on success — those live on the Freshness page now.
  // Non-repo kinds (space, future spec/service_node) don't have a
  // generation lifecycle so they pass through unchanged.
  const visibleServices = useMemo(() => {
    const services = undocumentedServices ?? [];
    if (services.length === 0) return services;
    const completed = generationList.filter(
      (g) => g.status === "created" || g.status === "skipped",
    );
    const completedServiceNodeIds = new Set(
      completed
        .map((g) => g.serviceNodeId)
        .filter((id): id is string => id !== null),
    );
    const completedTitles = completed.map((g) => g.title);
    return services.filter((s) => {
      if (s.kind !== "repo") return true;
      if (s.serviceNodeId && completedServiceNodeIds.has(s.serviceNodeId))
        return false;
      if (
        completedTitles.some(
          (t) => t === s.name || t.startsWith(s.name + " "),
        )
      )
        return false;
      return true;
    });
  }, [undocumentedServices, generationList]);

  const handleGenerate = (service: UndocumentedService) => {
    if (!service.serviceNodeId) return;
    setGenerateTarget({
      serviceNodeId: service.serviceNodeId,
      repoName: service.name,
    });
  };

  const handleDismiss = (service: UndocumentedService) => {
    dismiss.mutate(
      { kind: service.kind, subjectId: service.id },
      {
        onSuccess: () => {
          toast({
            title: "Dismissed",
            description: `${service.fullName} won't surface here again.`,
            // Undo restores the row via the DELETE endpoint. Toast
            // duration is the operator's recovery window for misclicks.
            action: (
              <ToastAction
                altText="Undo dismiss"
                onClick={() =>
                  undismiss.mutate({ kind: service.kind, subjectId: service.id })
                }
              >
                Undo
              </ToastAction>
            ),
          });
        },
        onError: (err: unknown) => {
          const message = (err as { message?: string })?.message;
          toast({
            title: "Couldn't dismiss",
            description: message ?? "Unknown error",
            variant: "destructive",
          });
        },
      },
    );
  };

  const handleRetry = (service: UndocumentedService, gen: DocGeneration) => {
    if (!service.serviceNodeId || !gen.spaceId) {
      handleGenerate(service);
      return;
    }
    generateDocs.mutate(
      { spaceId: gen.spaceId, serviceNodeIds: [service.serviceNodeId] },
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: ["docs"] });
          qc.invalidateQueries({ queryKey: ["freshness", "undocumented"] });
          toast({
            title: "Retry started",
            description: `Re-generating doc for ${service.name}.`,
          });
        },
        onError: (err: unknown) => {
          const status = (err as { status?: number })?.status;
          const message = (err as { message?: string })?.message;
          if (status === 409) {
            toast({
              title: "Generation already in progress",
              description: "Wait for the current generation to finish.",
              variant: "destructive",
            });
          } else {
            toast({
              title: "Retry failed",
              description: message ?? "Unknown error",
              variant: "destructive",
            });
          }
        },
      },
    );
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-base font-bold text-foreground tracking-tight">
          Coverage gaps
        </h1>
        <p className="mt-1 text-xs text-muted-foreground">
          Things in your codebase or Confluence that don't have a trusted
          doc-code link yet. Generate, link, or dismiss to clear the gap.
        </p>
      </div>

      <UndocumentedTable
        services={visibleServices}
        generations={generationList}
        onGenerate={handleGenerate}
        onRetry={handleRetry}
        onDismiss={handleDismiss}
      />

      {generateTarget && (
        <GenerateDocModal
          serviceNodeId={generateTarget.serviceNodeId}
          repoName={generateTarget.repoName}
          onClose={() => setGenerateTarget(null)}
        />
      )}
    </div>
  );
}
