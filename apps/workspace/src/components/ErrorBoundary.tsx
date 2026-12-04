import React, { Component, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
  /**
   * When this value changes, a failed boundary resets itself. Navigation passes
   * the active module and tab, so leaving a broken view is itself the recovery.
   */
  resetKey?: unknown;
  onError?: (error: Error, errorInfo: unknown) => void;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

/**
 * A render failure is a display failure: no command reached the kernel, so the
 * record still stands. The fallback says that in one breath and offers the only
 * useful action, a re-render of the same data.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: unknown) {
    console.error('[ErrorBoundary]', error, errorInfo);
    this.props.onError?.(error, errorInfo);
  }

  componentDidUpdate(prevProps: Props) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, error: null });
    }
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;
      return (
        <div
          role="alert"
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            gap: 9,
            margin: '48px auto',
            maxWidth: 430,
            padding: '26px 24px',
            background: 'var(--bg-panel)',
            border: '1px dashed var(--border-strong)',
            borderRadius: 'var(--radius-xs)',
            fontFamily: 'var(--font-sans)',
          }}
        >
          <span
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: 10.5,
              letterSpacing: '0.14em',
              textTransform: 'uppercase',
              color: 'var(--ink-tertiary)',
            }}
          >
            Surface failed
          </span>
          <span style={{ fontSize: 16, fontWeight: 540, color: 'var(--ink-primary)' }}>
            This view could not render.
          </span>
          <span style={{ fontSize: 12.5, lineHeight: 1.55, color: 'var(--ink-secondary)' }}>
            No command was sent, so the record is unchanged. Retrying re-renders the same data.
          </span>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, error: null })}
            style={{
              marginTop: 5,
              padding: '7px 15px',
              background: 'var(--ink-primary)',
              color: 'var(--ink-inverse)',
              border: 'none',
              borderRadius: 'var(--radius-xs)',
              fontFamily: 'var(--font-mono)',
              fontSize: 10.5,
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
              cursor: 'pointer',
            }}
          >
            Retry
          </button>
          {this.state.error?.message ? (
            <details style={{ marginTop: 3, width: '100%' }}>
              <summary
                style={{
                  cursor: 'pointer',
                  fontFamily: 'var(--font-mono)',
                  fontSize: 10,
                  letterSpacing: '0.06em',
                  color: 'var(--ink-tertiary)',
                }}
              >
                Technical detail
              </summary>
              <pre
                style={{
                  margin: '8px 0 0',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  fontFamily: 'var(--font-mono)',
                  fontSize: 10.5,
                  lineHeight: 1.5,
                  color: 'var(--ink-tertiary)',
                  maxHeight: 140,
                  overflow: 'auto',
                }}
              >
                {this.state.error.message}
              </pre>
            </details>
          ) : null}
        </div>
      );
    }
    return this.props.children;
  }
}
