import { Outlet } from "react-router-dom";
import CosmicBackground from "@/components/auth/CosmicBackground";
import { AntAtlasHeroLogo } from "@/components/brand/AntAtlasHeroLogo";
import { AntAtlasWordmark } from "@/components/brand/AntAtlasLogoMark";

export default function OnboardingLayout() {
  return (
    <section className="relative flex min-h-dvh flex-col overflow-hidden bg-background">
      <CosmicBackground />

      <div className="relative z-10 flex flex-1 flex-col items-center justify-center px-4 py-10">
        <div className="w-full max-w-[560px]">
          <div className="mb-6 text-center">
            <AntAtlasHeroLogo className="mb-4" />
            <AntAtlasWordmark
              className="text-lg animate-fade-in-up"
              style={{ animationDelay: "0.05s" }}
              as="h1"
            />
          </div>
          <Outlet />
        </div>
      </div>
    </section>
  );
}
