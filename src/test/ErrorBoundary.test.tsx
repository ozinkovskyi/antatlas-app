import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ErrorBoundary } from "../components/ErrorBoundary";

// React logs caught errors to console.error during tests; suppress to keep
// output readable. We restore the spy after each test.
let errorSpy: ReturnType<typeof vi.spyOn> | null = null;

beforeEach(() => {
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  errorSpy?.mockRestore();
  errorSpy = null;
});

function Boom({ shouldThrow, message }: { shouldThrow: boolean; message?: string }) {
  if (shouldThrow) {
    throw new Error(message ?? "kaboom");
  }
  return <div data-testid="ok">ok</div>;
}

describe("ErrorBoundary", () => {
  it("renders children when nothing throws", () => {
    render(
      <ErrorBoundary>
        <Boom shouldThrow={false} />
      </ErrorBoundary>,
    );
    expect(screen.getByTestId("ok")).toBeInTheDocument();
  });

  it("renders the safe fallback UI when a child throws", () => {
    render(
      <ErrorBoundary surface="Review queue">
        <Boom shouldThrow={true} message="tabs is undefined" />
      </ErrorBoundary>,
    );
    const fallback = screen.getByTestId("error-boundary-fallback");
    expect(fallback).toBeInTheDocument();
    expect(fallback.textContent).toMatch(/Review queue/);
    expect(fallback.textContent).toMatch(/tabs is undefined/);
  });

  it("recovers when Try again is clicked and the child no longer throws", () => {
    function Wrapper({ throwIt }: { throwIt: boolean }) {
      return (
        <ErrorBoundary>
          <Boom shouldThrow={throwIt} />
        </ErrorBoundary>
      );
    }
    const { rerender } = render(<Wrapper throwIt={true} />);
    expect(screen.getByTestId("error-boundary-fallback")).toBeInTheDocument();

    rerender(<Wrapper throwIt={false} />);
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));

    expect(screen.queryByTestId("error-boundary-fallback")).not.toBeInTheDocument();
    expect(screen.getByTestId("ok")).toBeInTheDocument();
  });

  it("invokes a custom fallback when provided", () => {
    render(
      <ErrorBoundary fallback={(error) => <div data-testid="custom">caught: {error.message}</div>}>
        <Boom shouldThrow={true} message="from-child" />
      </ErrorBoundary>,
    );
    expect(screen.getByTestId("custom").textContent).toBe("caught: from-child");
  });
});
