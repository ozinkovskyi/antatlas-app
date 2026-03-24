import { NavLink, useLocation } from "react-router-dom";
import { BarChart3, Map, GitBranch, Settings, ChevronLeft, ChevronRight } from "lucide-react";

const navItems = [
  { to: "/dashboard", label: "Freshness", icon: BarChart3 },
  { to: "/dashboard/architecture", label: "Architecture", icon: Map, beta: true },
  { to: "/dashboard/trails", label: "Feature trails", icon: GitBranch, beta: true },
  { to: "/dashboard/settings", label: "Settings", icon: Settings },
];

interface AppSidebarProps {
  collapsed: boolean;
  onToggle: () => void;
}

export default function AppSidebar({ collapsed, onToggle }: AppSidebarProps) {
  const location = useLocation();

  return (
    <aside
      className={`flex flex-col border-r border-sidebar-border bg-sidebar transition-all duration-200 ${
        collapsed ? "w-14" : "w-[220px]"
      }`}
    >
      <div className="flex h-12 items-center justify-between border-b border-sidebar-border px-3">
        {!collapsed && (
          <span className="text-sm font-semibold text-sidebar-accent-foreground tracking-tight">AntAtlas</span>
        )}
        <button
          onClick={onToggle}
          className="flex h-7 w-7 items-center justify-center rounded-md text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors"
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>
      </div>

      <nav className="flex-1 py-2 px-2 space-y-0.5">
        {navItems.map((item) => {
          const isActive =
            item.to === "/dashboard"
              ? location.pathname === "/dashboard"
              : location.pathname.startsWith(item.to);

          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={`flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium transition-colors ${
                isActive
                  ? "bg-sidebar-accent text-sidebar-accent-foreground"
                  : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
              }`}
            >
              <item.icon className="h-4 w-4 shrink-0" strokeWidth={1.5} />
              {!collapsed && (
                <span className="flex items-center gap-2">
                  {item.label}
                  {item.beta && (
                    <span className="rounded bg-sidebar-accent px-1.5 py-0.5 text-[10px] font-medium text-sidebar-muted uppercase tracking-wider">
                      beta
                    </span>
                  )}
                </span>
              )}
            </NavLink>
          );
        })}
      </nav>
    </aside>
  );
}
