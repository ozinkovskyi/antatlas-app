import { Outlet } from "react-router-dom";
import CosmicBackground from "@/components/auth/CosmicBackground";
import { AntAtlasHeroLogo } from "@/components/brand/AntAtlasHeroLogo";
import { AntAtlasWordmark } from "@/components/brand/AntAtlasLogoMark";

export default function AuthLayout() {
  return (
    <section className="relative flex min-h-dvh flex-col overflow-hidden bg-background">
      <CosmicBackground />

      <div className="relative z-10 flex flex-1 flex-col items-center justify-center px-4 py-10">
        <div className="w-full max-w-[400px]">
          <div className="mb-8 text-center">
            <AntAtlasHeroLogo className="mb-4" />
            <AntAtlasWordmark
              className="text-xl animate-fade-in-up"
              style={{ animationDelay: "0.05s" }}
              as="h1"
            />
            <p
              className="mt-1 text-sm text-text-secondary animate-fade-in-up"
              style={{ animationDelay: "0.12s" }}
            >
              Docs freshness for distributed systems
            </p>
          </div>
          <Outlet />
        </div>
      </div>
    </section>
  );
}
