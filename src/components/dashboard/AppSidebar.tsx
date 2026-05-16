import { NavLink, useLocation } from "react-router-dom";
import { Activity, BookOpen, ChevronsRight, Map, GitBranch, Settings, Github, Inbox, Info } from "lucide-react";
import { AntAtlasWordmark } from "@/components/brand/AntAtlasLogoMark";
import { useSettings } from "@/hooks/useSettings";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

const SHOW_PLACEHOLDER_NAV = import.meta.env.VITE_SHOW_PLACEHOLDER_NAV === "true";

const navItems = [
  { to: "/dashboard", label: "Freshness", icon: Activity },
  { to: "/dashboard/coverage-gaps", label: "Coverage gaps", icon: BookOpen },
  { to: "/dashboard/review", label: "Review queue", icon: Inbox },
  ...(SHOW_PLACEHOLDER_NAV
    ? [
        { to: "/dashboard/architecture", label: "Architecture", icon: Map, beta: true },
        { to: "/dashboard/trails", label: "Feature trails", icon: GitBranch, beta: true },
        // 2026-05-16 — Limitations is a transparency page that's
        // useful internally but premature to expose to pilot users
        // (it documents WIP gaps and trust caveats). Hide behind the
        // same `VITE_SHOW_PLACEHOLDER_NAV` flag as the other beta
        // surfaces. Route stays mounted in App.tsx so anyone with the
        // URL can still reach it.
        { to: "/dashboard/limitations", label: "Limitations", icon: Info },
      ]
    : []),
  { to: "/dashboard/settings", label: "Settings", icon: Settings },
];

interface AppSidebarProps {
  collapsed: boolean;
  onToggle: () => void;
}

export default function AppSidebar({ collapsed, onToggle }: AppSidebarProps) {
  const location = useLocation();
  const { data: settings } = useSettings();
  const githubUrl = settings?.github.connected && settings.github.accountLogin
    ? `https://github.com/${settings.github.accountLogin}`
    : null;

  return (
    <aside
      className={`flex flex-col bg-sidebar border-r border-sidebar-border transition-[width] duration-200 ease-out ${
        collapsed ? "w-12" : "w-[220px]"
      }`}
    >
      {/* Brand */}
      <div className="flex h-11 items-center border-b border-sidebar-border px-2">
        <button
          type="button"
          onClick={onToggle}
          className={`group flex w-full items-center rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-sidebar-accent/50 ${
            collapsed ? "justify-center" : "justify-start"
          }`}
          aria-label={collapsed ? "AntAtlas — expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? (
            <ChevronsRight className="h-4 w-4 shrink-0 text-sidebar-foreground" strokeWidth={1.75} />
          ) : (
            <AntAtlasWordmark className="text-sm" />
          )}
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 py-3 px-2 space-y-0.5">
        {navItems.map((item) => {
          const isActive =
            item.to === "/dashboard"
              ? location.pathname === "/dashboard"
              : location.pathname.startsWith(item.to);

          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={`group flex items-center gap-2 rounded-md px-2 text-xs font-medium transition-colors ${
                isActive
                  ? "bg-sidebar-accent text-sidebar-accent-foreground border-l-2 border-accent"
                  : "text-sidebar-foreground hover:bg-sidebar-accent/50 hover:text-sidebar-accent-foreground border-l-2 border-transparent"
              }`}
              title={collapsed ? item.label : undefined}
            >
              <item.icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
              {!collapsed && (
                <span className="flex items-center gap-1.5 truncate">
                  {item.label}
                  {item.beta && (
                    <span className="rounded px-1 py-px text-2xs font-medium text-sidebar-muted border border-sidebar-border">
                      β
                    </span>
                  )}
                </span>
              )}
            </NavLink>
          );
        })}
      </nav>

      {/* Footer */}
      <div className="border-t border-sidebar-border px-3 py-2 flex items-center justify-between">
        {!collapsed && <span className="text-2xs text-sidebar-muted">v0.1.0</span>}
        {githubUrl && (
          <Tooltip>
            <TooltipTrigger asChild>
              <a
                href={githubUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`text-sidebar-muted hover:text-sidebar-foreground transition-colors ${collapsed ? "mx-auto" : ""}`}
              >
                <Github className="h-3.5 w-3.5" strokeWidth={1.75} />
              </a>
            </TooltipTrigger>
            <TooltipContent side="top">
              Open GitHub
            </TooltipContent>
          </Tooltip>
        )}
      </div>
    </aside>
  );
}
