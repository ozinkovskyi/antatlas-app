import { Outlet } from "react-router-dom";
import { useState } from "react";
import TopBar from "@/components/dashboard/TopBar";
import AppSidebar from "@/components/dashboard/AppSidebar";

export default function DashboardLayout() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  return (
    <div className="flex h-screen bg-background overflow-hidden">
      <AppSidebar collapsed={sidebarCollapsed} onToggle={() => setSidebarCollapsed(!sidebarCollapsed)} />
      <div className="flex flex-1 flex-col min-w-0">
        <TopBar onToggleSidebar={() => setSidebarCollapsed(!sidebarCollapsed)} />
        <main className="flex-1 overflow-y-auto">
          <div className="px-6 py-5 max-w-[1400px]">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}