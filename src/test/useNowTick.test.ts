import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useNowTick } from "@/hooks/useNowTick";

describe("useNowTick", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-28T12:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns the initial Date.now() on mount", () => {
    const { result } = renderHook(() => useNowTick(30_000));
    expect(result.current).toBe(Date.parse("2026-05-28T12:00:00.000Z"));
  });

  it("re-renders every intervalMs with the updated Date.now()", () => {
    const { result } = renderHook(() => useNowTick(10_000));
    const initial = result.current;
    // Advance 10s — interval should fire once and re-render.
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(result.current).toBe(initial + 10_000);
    // Another 10s — fires again.
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(result.current).toBe(initial + 20_000);
  });

  it("clears the interval on unmount (no leak)", () => {
    const { unmount } = renderHook(() => useNowTick(5_000));
    const clearSpy = vi.spyOn(window, "clearInterval");
    unmount();
    expect(clearSpy).toHaveBeenCalled();
  });

  it("restarts the interval when intervalMs changes", () => {
    const { result, rerender } = renderHook(
      ({ ms }: { ms: number }) => useNowTick(ms),
      { initialProps: { ms: 30_000 } },
    );
    const initial = result.current;
    // Halve the interval — next tick should arrive at 15s, not 30s.
    rerender({ ms: 15_000 });
    act(() => {
      vi.advanceTimersByTime(15_000);
    });
    expect(result.current).toBe(initial + 15_000);
  });
});
