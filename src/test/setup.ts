import "@testing-library/jest-dom";

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
  }),
});

// Radix UI primitives (Slider, Popover, Tooltip, …) call ResizeObserver from
// their layout effects. jsdom doesn't ship one — provide a no-op stub so
// component tests can render Radix-based controls without crashing.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
(globalThis as { ResizeObserver?: typeof ResizeObserverStub }).ResizeObserver = ResizeObserverStub;

// FreshnessTable's keyboard-navigation effect calls scrollIntoView on the
// focused row. jsdom doesn't implement it; without the stub, every focus
// change throws in tests.
if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = function () {};
}
