import { cn } from "@/lib/utils";

type TriumphIncMarkProps = {
  className?: string;
  /** Accessible name (logo is decorative when false and parent provides context) */
  title?: string;
  decorative?: boolean;
};

/** Triumph Inc. wordmark companion mark — stylized T on primary tile */
export function TriumphIncMark({ className, title = "Triumph Inc.", decorative }: TriumphIncMarkProps) {
  return (
    <svg
      className={cn("shrink-0", className)}
      viewBox="0 0 32 32"
      role={decorative ? "presentation" : "img"}
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : title}
    >
      {!decorative ? <title>{title}</title> : null}
      <rect className="fill-primary" x="2" y="2" width="28" height="28" rx="7" />
      <path
        className="fill-primary-foreground"
        d="M8 9h16v2.75h-5.5v11.25h-3V11.75H8V9z"
      />
    </svg>
  );
}
