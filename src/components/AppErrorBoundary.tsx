import { Component, type ReactNode } from "react";

/** How long a failed page waits before it tries again by itself. */
export const RETRY_MS = 60_000;

/**
 * The last thing between a failure and a blank page.
 *
 * Measured 2026-12-22: when one page file could not be downloaded (a tab left
 * open across two deploys, or one dropped request), React removed the whole
 * page and left nothing: no text, no button, on /ops and on the rider home.
 * Nobody stands beside a wall screen to press reload, so it also retries.
 */
export class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  private timer: ReturnType<typeof setTimeout> | null = null;

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.timer ??= setTimeout(() => window.location.reload(), RETRY_MS);
  }

  componentWillUnmount() {
    if (this.timer) clearTimeout(this.timer);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="route-loading" role="alert" style={{ alignContent: "center", gap: 16, padding: 24, lineHeight: 1.4 }}>
        <p>This page did not load completely. It tries again by itself every minute.</p>
        <button type="button" style={{ minHeight: 44, padding: "0 16px", font: "inherit" }} onClick={() => window.location.reload()}>Reload now</button>
      </main>
    );
  }
}
