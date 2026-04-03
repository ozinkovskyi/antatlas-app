import { useState } from "react";
import { GitBranch, Network } from "lucide-react";
import AntColonyHero from "@/components/canvas/colony/AntColonyHero";

export function ArchitecturePage() {
  const [showDemo, setShowDemo] = useState(false);

  if (showDemo) {
    return <AntColonyHero />;
  }

  return (
    <PlaceholderPage
      icon={<Network className="h-5 w-5" />}
      title="Architecture"
      description="Visualise your service graph, dependencies, and ownership across all connected repositories. Coming soon in beta."
      onDemo={() => setShowDemo(true)}
    />
  );
}

export function FeatureTrailsPage() {
  return (
    <PlaceholderPage
      icon={<GitBranch className="h-5 w-5" />}
      title="Feature trails"
      description="Track feature implementation across services and documentation. Coming soon in beta."
    />
  );
}

function PlaceholderPage({
  icon,
  title,
  description,
  onDemo,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  onDemo?: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-20">
      <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-muted text-muted-foreground mb-4">
        {icon}
      </div>
      <h1 className="text-base font-semibold text-foreground mb-1">{title}</h1>
      <p className="text-sm text-muted-foreground text-center max-w-sm">{description}</p>
      <span className="mt-3 rounded-md bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground uppercase tracking-wider">
        Beta
      </span>
      {onDemo && (
        <button
          onClick={onDemo}
          className="mt-4 inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted transition-colors"
        >
          See demo
        </button>
      )}
    </div>
  );
}
