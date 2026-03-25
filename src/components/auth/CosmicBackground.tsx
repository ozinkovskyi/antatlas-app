import AntConstellation from "./AntConstellation";

/** Canvas constellation + soft nebula blobs (same stack as auth hero). */
export default function CosmicBackground() {
  return (
    <>
      <AntConstellation />
      <div className="pointer-events-none absolute inset-0 z-[1]">
        <div className="absolute -left-32 top-16 h-[420px] w-[420px] rounded-full bg-accent/[0.07] blur-[120px]" />
        <div className="absolute -right-32 top-24 h-[360px] w-[360px] rounded-full bg-[hsl(175_65%_45%/0.05)] blur-[120px]" />
      </div>
    </>
  );
}
