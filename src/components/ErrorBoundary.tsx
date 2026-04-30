import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

interface Props {
  // Optional name shown in the fallback so reviewers can tell which surface
  // tripped (e.g. "Review queue" vs "Freshness page").
  surface?: string;
  children: ReactNode;
  // Optional custom fallback. When omitted, renders the default safe-UI card.
  fallback?: (error: Error, reset: () => void) => ReactNode;
}

interface State {
  error: Error | null;
}

// React error boundary. Without one, an exception during render anywhere in the
// dashboard produces a white screen — the running api occasionally serves a
// previous summary shape during deploys, and a single missing field would
// otherwise crash the whole tree. This isolates each routed page so one
// surface's crash doesn't take the rest of the app with it.
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    if (typeof console !== "undefined") {
      console.error("[ErrorBoundary]", this.props.surface ?? "unknown", error, info);
    }
  }

  reset = (): void => {
    this.setState({ error: null });
  };

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    if (this.props.fallback) {
      return this.props.fallback(error, this.reset);
    }

    return (
      <div
        role="alert"
        aria-live="assertive"
        data-testid="error-boundary-fallback"
        className="flex min-h-[40vh] items-center justify-center p-6"
      >
        <div className="w-full max-w-md rounded-lg border border-border bg-card p-6 shadow-sm">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" aria-hidden="true" />
            <div className="flex-1 space-y-2">
              <h2 className="text-base font-semibold text-foreground">
                Something broke on this page
              </h2>
              <p className="text-sm text-muted-foreground">
                {this.props.surface
                  ? `The ${this.props.surface} hit an error and stopped rendering.`
                  : "This view hit an error and stopped rendering."}{" "}
                The rest of the dashboard is still usable.
              </p>
              <pre className="max-h-32 overflow-auto rounded bg-muted p-2 text-xs text-muted-foreground">
                {error.message || String(error)}
              </pre>
              <div className="flex gap-2 pt-1">
                <Button size="sm" variant="outline" onClick={this.reset}>
                  <RefreshCw className="h-4 w-4" />
                  Try again
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    if (typeof window !== "undefined") window.location.reload();
                  }}
                >
                  Reload page
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }
}

export default ErrorBoundary;
