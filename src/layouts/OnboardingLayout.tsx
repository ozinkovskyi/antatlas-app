import { Outlet } from "react-router-dom";

export default function OnboardingLayout() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <div className="w-full max-w-[560px] px-4">
        <div className="mb-6 text-center">
          <h1 className="text-lg font-semibold text-foreground tracking-tight">AntAtlas</h1>
        </div>
        <Outlet />
      </div>
    </div>
  );
}
