import { useId } from "react";
import { cn } from "@/lib/utils";

type AntAtlasHeroLogoProps = {
  className?: string;
  /** Outer wrapper; inner size matches antatlas-navigator Hero (72px / 96px at md). */
  size?: "auth" | "hero";
};

/**
 * Animated ant mark from antatlas-navigator Hero — fade-in-up, ant-float, leg/antenna SMIL motion.
 */
export function AntAtlasHeroLogo({ className, size = "auth" }: AntAtlasHeroLogoProps) {
  const uid = useId().replace(/:/g, "");
  const gradId = `${uid}-ant-icon-grad`;

  const box =
    size === "hero"
      ? "w-[72px] h-[72px] md:w-[96px] md:h-[96px]"
      : "w-[52px] h-[52px] sm:w-14 sm:h-14";

  return (
    <div className={cn("flex justify-center animate-fade-in-up", className)}>
      <div className={cn("relative animate-ant-float", box)}>
        <div className="absolute inset-0 scale-125 rounded-full bg-accent/[0.06] blur-lg" />
        <svg
          viewBox="0 0 120 120"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="relative h-full w-full drop-shadow-[0_0_24px_hsl(16_85%_56%/0.5)]"
          aria-hidden
        >
          <ellipse cx="60" cy="88" rx="15" ry="13" fill={`url(#${gradId})`} />
          <ellipse cx="60" cy="64" rx="11" ry="10" fill={`url(#${gradId})`} />
          <ellipse cx="60" cy="44" rx="13" ry="12" fill={`url(#${gradId})`} />
          <path d="M49 60 Q34 52 24 46" stroke="hsl(16 85% 56%)" strokeWidth="2.5" strokeLinecap="round">
            <animateTransform
              attributeName="transform"
              type="rotate"
              values="0 49 60;-4 49 60;0 49 60;4 49 60;0 49 60"
              dur="3s"
              repeatCount="indefinite"
            />
          </path>
          <path d="M49 66 Q31 66 20 60" stroke="hsl(16 85% 56%)" strokeWidth="2.5" strokeLinecap="round">
            <animateTransform
              attributeName="transform"
              type="rotate"
              values="0 49 66;3 49 66;0 49 66;-3 49 66;0 49 66"
              dur="2.8s"
              repeatCount="indefinite"
            />
          </path>
          <path d="M49 74 Q34 80 26 88" stroke="hsl(16 85% 56%)" strokeWidth="2.5" strokeLinecap="round">
            <animateTransform
              attributeName="transform"
              type="rotate"
              values="0 49 74;-3 49 74;0 49 74;3 49 74;0 49 74"
              dur="3.2s"
              repeatCount="indefinite"
            />
          </path>
          <path d="M71 60 Q86 52 96 46" stroke="hsl(16 85% 56%)" strokeWidth="2.5" strokeLinecap="round">
            <animateTransform
              attributeName="transform"
              type="rotate"
              values="0 71 60;4 71 60;0 71 60;-4 71 60;0 71 60"
              dur="3s"
              repeatCount="indefinite"
            />
          </path>
          <path d="M71 66 Q89 66 100 60" stroke="hsl(16 85% 56%)" strokeWidth="2.5" strokeLinecap="round">
            <animateTransform
              attributeName="transform"
              type="rotate"
              values="0 71 66;-3 71 66;0 71 66;3 71 66;0 71 66"
              dur="2.8s"
              repeatCount="indefinite"
            />
          </path>
          <path d="M71 74 Q86 80 94 88" stroke="hsl(16 85% 56%)" strokeWidth="2.5" strokeLinecap="round">
            <animateTransform
              attributeName="transform"
              type="rotate"
              values="0 71 74;3 71 74;0 71 74;-3 71 74;0 71 74"
              dur="3.2s"
              repeatCount="indefinite"
            />
          </path>
          <g>
            <animateTransform
              attributeName="transform"
              type="rotate"
              values="0 52 36;-8 52 36;0 52 36;5 52 36;0 52 36"
              dur="4s"
              repeatCount="indefinite"
            />
            <path d="M52 36 Q40 18 30 10" stroke="hsl(16 85% 56%)" strokeWidth="2.5" strokeLinecap="round" />
            <circle cx="30" cy="10" r="3.5" fill="hsl(16 85% 56%)" />
          </g>
          <g>
            <animateTransform
              attributeName="transform"
              type="rotate"
              values="0 68 36;8 68 36;0 68 36;-5 68 36;0 68 36"
              dur="4s"
              repeatCount="indefinite"
            />
            <path d="M68 36 Q80 18 90 10" stroke="hsl(16 85% 56%)" strokeWidth="2.5" strokeLinecap="round" />
            <circle cx="90" cy="10" r="3.5" fill="hsl(16 85% 56%)" />
          </g>
          <circle cx="52" cy="41" r="5" fill="hsl(222 30% 6%)" />
          <circle cx="68" cy="41" r="5" fill="hsl(222 30% 6%)" />
          <circle cx="53" cy="40" r="2" fill="hsl(175 65% 45%)" />
          <circle cx="69" cy="40" r="2" fill="hsl(175 65% 45%)" />
          <path d="M53 54 Q48 60 44 58" stroke="hsl(16 85% 56%)" strokeWidth="2" strokeLinecap="round" />
          <path d="M67 54 Q72 60 76 58" stroke="hsl(16 85% 56%)" strokeWidth="2" strokeLinecap="round" />
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="hsl(16 85% 60%)" />
              <stop offset="100%" stopColor="hsl(16 85% 40%)" />
            </linearGradient>
          </defs>
        </svg>
      </div>
    </div>
  );
}
