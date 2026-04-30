import "@testing-library/jest-dom";

// jsdom logs "Not implemented: window.scrollTo" when react-virtual schedules
// scrolls during keyboard nav. Stub it so test output isn't drowned in noise.
window.scrollTo = (() => {}) as typeof window.scrollTo;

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

// jsdom does not implement IntersectionObserver. Tests that rely on the
// observer (e.g. the freshness pagination sentinel) trigger callbacks via
// `(globalThis as any).__mockIntersectionObservers.at(-1)?.trigger([...])`.
type MockObserver = {
  callback: IntersectionObserverCallback;
  trigger: (entries: Partial<IntersectionObserverEntry>[]) => void;
  observed: Element[];
  observe: (el: Element) => void;
  unobserve: (el: Element) => void;
  disconnect: () => void;
  takeRecords: () => IntersectionObserverEntry[];
};

const mockObservers: MockObserver[] = [];

class MockIntersectionObserver implements IntersectionObserver {
  readonly root = null;
  readonly rootMargin = "";
  readonly thresholds: ReadonlyArray<number> = [];
  private record: MockObserver;

  constructor(callback: IntersectionObserverCallback) {
    const observed: Element[] = [];
    this.record = {
      callback,
      observed,
      observe: (el) => { observed.push(el); },
      unobserve: (el) => {
        const i = observed.indexOf(el);
        if (i >= 0) observed.splice(i, 1);
      },
      disconnect: () => { observed.length = 0; },
      takeRecords: () => [],
      trigger: (entries) => callback(entries as IntersectionObserverEntry[], this),
    };
    mockObservers.push(this.record);
  }
  observe(el: Element) { this.record.observe(el); }
  unobserve(el: Element) { this.record.unobserve(el); }
  disconnect() { this.record.disconnect(); }
  takeRecords() { return this.record.takeRecords(); }
}

(globalThis as unknown as { IntersectionObserver: typeof MockIntersectionObserver }).IntersectionObserver = MockIntersectionObserver;
(globalThis as unknown as { __mockIntersectionObservers: MockObserver[] }).__mockIntersectionObservers = mockObservers;
