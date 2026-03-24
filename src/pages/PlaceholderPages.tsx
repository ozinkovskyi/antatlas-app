import { Map, GitBranch } from "lucide-react";

export function ArchitecturePage() {
  return (
    <PlaceholderPage
      icon={<Map className="h-5 w-5" />}
      title="Architecture"
      description="Service dependency mapping and architecture visualization. Coming soon in beta."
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
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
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
    </div>
  );
}
