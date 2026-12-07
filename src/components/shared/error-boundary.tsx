import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, Home, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/** Keeps a broken screen from taking over the whole app and always offers a way home. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("SeekPlay screen failed", error, info.componentStack);
  }

  private goHome = () => {
    window.location.hash = "#/";
    this.setState({ error: null });
  };

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex h-full min-h-[320px] flex-col items-center justify-center gap-3 px-6 text-center">
        <span className="flex size-11 items-center justify-center rounded-xl bg-danger/10 text-danger">
          <AlertTriangle className="size-5" />
        </span>
        <h1 className="text-md font-semibold">This screen hit a problem</h1>
        <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
          The rest of SeekPlay is still running. Try the screen again, or return to Home without
          closing the app.
        </p>
        {this.state.error.message ? (
          <p className="max-w-md rounded-lg border border-border bg-elevated/60 px-3 py-2 font-mono text-2xs text-muted-foreground">
            {this.state.error.message}
          </p>
        ) : null}
        <div className="mt-1 flex flex-wrap justify-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => this.setState({ error: null })}>
            <RotateCcw />
            Try again
          </Button>
          <Button size="sm" onClick={this.goHome}>
            <Home />
            Back to Home
          </Button>
        </div>
      </div>
    );
  }
}
