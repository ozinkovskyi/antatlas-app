import { LogOut, Settings, ChevronDown } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useUser, useClerk } from "@clerk/clerk-react";
import { TriumphIncMark } from "@/components/brand/TriumphIncMark";
import ThemeToggle from "@/components/ThemeToggle";
import { useMe } from "@/hooks/useMe";
import { isDemoMode, endDemoSession } from "@/lib/demoMode";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export default function TopBar() {
  const navigate = useNavigate();
  const { user } = useUser();
  const { signOut } = useClerk();
  const { data: me } = useMe();

  const initials = isDemoMode()
    ? "TA"
    : user
      ? (user.firstName?.[0] ?? "") + (user.lastName?.[0] ?? user.primaryEmailAddress?.emailAddress[0] ?? "")
      : "??";

  const handleLogout = async () => {
    if (isDemoMode()) {
      endDemoSession();
      navigate("/auth/login", { replace: true });
      return;
    }
    await signOut();
    navigate("/auth/login", { replace: true });
  };

  return (
    <header className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-4">
      <div className="flex min-w-0 items-center gap-2">
        <TriumphIncMark className="size-7" />
        <span className="truncate text-sm font-semibold tracking-tight text-foreground">{me?.org.name ?? "—"}</span>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <ThemeToggle />
        <button
          type="button"
          onClick={() => navigate("/dashboard/settings")}
          className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
        >
          <Settings className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              data-testid="topbar-account-trigger"
              className="flex items-center gap-1.5 rounded-md px-1.5 py-1 hover:bg-muted transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs font-medium">
                {initials.toUpperCase()}
              </div>
              <ChevronDown className="h-3 w-3 text-muted-foreground" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuLabel className="font-normal text-xs text-muted-foreground">Account</DropdownMenuLabel>
            {me?.membership && (
              <DropdownMenuLabel
                data-testid="topbar-role-row"
                className="flex items-center justify-between gap-2 font-normal text-xs text-muted-foreground"
              >
                <span>Role</span>
                <RoleChip role={me.membership.role} />
              </DropdownMenuLabel>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem className="cursor-pointer text-sm" onSelect={handleLogout}>
              <LogOut className="mr-2 h-3.5 w-3.5" strokeWidth={1.75} />
              Log out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}

// S2.3 — caller's role in the chrome. 2026-05-27: moved from the always-
// visible header into the Account dropdown to reduce header noise (pilot
// feedback). Same palette as the SettingsPage role chip — Owner=success,
// Approver=accent, Viewer=muted — so the visual language stays uniform
// between Account menu + Members list.
const ROLE_CHIP_STYLE: Record<"Owner" | "Approver" | "Viewer", string> = {
  Owner: "text-success bg-success/10 border-success/20",
  Approver: "text-accent bg-accent/10 border-accent/20",
  Viewer: "text-muted-foreground bg-surface-subtle border-border",
};

function RoleChip({ role }: { role: "Owner" | "Approver" | "Viewer" }) {
  return (
    <span
      data-testid="topbar-role-chip"
      data-role={role}
      title={`Your role in this org: ${role}`}
      className={`inline-flex shrink-0 rounded border px-1.5 py-0.5 text-2xs font-medium ${ROLE_CHIP_STYLE[role]}`}
    >
      {role}
    </span>
  );
}
