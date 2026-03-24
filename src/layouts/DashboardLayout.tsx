import { Outlet, useLocation } from "react-router-dom";
import { useState } from "react";
import TopBar from "@/components/dashboard/TopBar";
import AppSidebar from "@/components/dashboard/AppSidebar";

const FULLSCREEN_ROUTES = ["/dashboard/architecture"];

export default function DashboardLayout() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const location = useLocation();
  const isFullscreen = FULLSCREEN_ROUTES.includes(location.pathname);

  return (
    <div className="flex h-screen bg-background overflow-hidden">
      <AppSidebar collapsed={sidebarCollapsed} onToggle={() => setSidebarCollapsed(!sidebarCollapsed)} />
      <div className="flex flex-1 flex-col min-w-0">
        <TopBar onToggleSidebar={() => setSidebarCollapsed(!sidebarCollapsed)} />
        <main className="flex-1 overflow-hidden">
          {isFullscreen ? (
            <div className="h-full p-4">
              <Outlet />
            </div>
          ) : (
            <div className="px-6 py-5 max-w-[1400px] overflow-y-auto h-full">
              <Outlet />
            </div>
          )}
        </main>
      </div>
    </div>
  );
}