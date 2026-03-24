import { Settings, ChevronDown } from "lucide-react";
import { useNavigate } from "react-router-dom";

interface TopBarProps {
  onToggleSidebar: () => void;
}

export default function TopBar({ onToggleSidebar: _onToggleSidebar }: TopBarProps) {
  const navigate = useNavigate();

  return (
    <header className="flex h-11 items-center justify-between border-b border-border bg-card/80 backdrop-blur-sm px-4">
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold text-foreground">Acme Corp</span>
        <span className="rounded bg-muted px-1.5 py-0.5 text-2xs font-medium text-muted-foreground">Pilot</span>
      </div>

      <div className="flex items-center gap-1.5">
        <button
          onClick={() => navigate("/dashboard/settings")}
          className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
        >
          <Settings className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
        <button className="flex items-center gap-1.5 rounded-md px-1.5 py-1 hover:bg-muted transition-colors">
          <div className="flex h-6 w-6 items-center justify-center rounded-full bg-foreground text-background text-2xs font-medium">
            SC
          </div>
          <ChevronDown className="h-3 w-3 text-muted-foreground" />
        </button>
      </div>
    </header>
  );
}