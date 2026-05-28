import { useEffect, useState } from "react";

// Force a component re-render at a steady cadence so derived relative-
// time displays ("Updated 30s ago", "2h ago", …) advance with the wall
// clock instead of freezing on whatever value the last data fetch
// happened to land on.
//
// Returns the current Date.now() value, so the caller can pass it into
// a pure formatter like `formatRelative(iso, new Date(now))` and the
// dependency on `now` makes React re-evaluate the JSX every tick.
//
// Default tick: 30 s — wide enough to be cheap (≤120 re-renders/h per
// mounted instance) and tight enough that the "just now" → "1m ago"
// transition lands within half a minute of crossing the boundary.
export function useNowTick(intervalMs: number = 30_000): number {
  const [now, setNow] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}
