import { Outlet } from "react-router-dom";

export default function AuthLayout() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <div className="w-full max-w-[400px] px-4">
        <div className="mb-8 text-center">
          <h1 className="text-xl font-semibold text-foreground tracking-tight">AntAtlas</h1>
          <p className="mt-1 text-sm text-muted-foreground">Docs freshness for distributed systems</p>
        </div>
        <Outlet />
      </div>
    </div>
  );
}
