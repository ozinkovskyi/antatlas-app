import { Settings, ChevronDown } from "lucide-react";
import { useNavigate } from "react-router-dom";
import ThemeToggle from "@/components/ThemeToggle";

export default function TopBar() {
  const navigate = useNavigate();

  return (
    <header className="flex h-10 items-center justify-between border-b border-border/60 bg-card px-4">
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold text-foreground tracking-tight">Acme Corp</span>
      </div>

      <div className="flex items-center gap-1.5">
        <ThemeToggle />
        <button
          onClick={() => navigate("/dashboard/settings")}
          className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
        >
          <Settings className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
        <button className="flex items-center gap-1.5 rounded-md px-1.5 py-1 hover:bg-muted transition-colors">
          <div className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-foreground text-2xs font-medium">
            SC
          </div>
          <ChevronDown className="h-3 w-3 text-muted-foreground" />
        </button>
      </div>
    </header>
  );
}
