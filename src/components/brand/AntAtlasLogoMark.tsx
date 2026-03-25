import { cn } from "@/lib/utils";

/** Same asset as `<link rel="icon" href="/favicon.svg" />` (kept in sync with antatlas-navigator). */
export const ANTATLAS_FAVICON_SRC = "/favicon.svg";

type AntAtlasLogoMarkProps = Omit<React.ImgHTMLAttributes<HTMLImageElement>, "src" | "alt"> & {
  title?: string;
  /** Next to visible "AntAtlas" text; hide from assistive tech */
  decorative?: boolean;
};

export function AntAtlasLogoMark({
  className,
  title = "AntAtlas",
  decorative,
  ...props
}: AntAtlasLogoMarkProps) {
  return (
    <img
      src={ANTATLAS_FAVICON_SRC}
      alt={decorative ? "" : title}
      decoding="async"
      className={cn("shrink-0 object-contain", className)}
      aria-hidden={decorative ? true : undefined}
      {...props}
    />
  );
}

type AntAtlasWordmarkProps = {
  className?: string;
  as?: "h1" | "h2" | "span";
  style?: React.CSSProperties;
};

const wordmarkFont = "'Clash Display', 'Lexend', system-ui, sans-serif";

export function AntAtlasWordmark({ className, as: Tag = "span", style }: AntAtlasWordmarkProps) {
  return (
    <Tag
      className={cn("font-bold tracking-tight shimmer-text", className)}
      style={{ fontFamily: wordmarkFont, ...style }}
    >
      Ant<span className="text-accent">Atlas</span>
    </Tag>
  );
}
