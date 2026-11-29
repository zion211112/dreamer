import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
  onError?: (error: Error, errorInfo: ErrorInfo) => void;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('[ErrorBoundary]', error, errorInfo);
    this.props.onError?.(error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;
      return (
        <div style={{
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
          height: '100%', padding: 24, background: 'var(--bg-elevated)',
          border: '1px solid var(--border-subtle)', borderRadius: 8,
          fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--ink-secondary)'
        }}>
          <AlertTriangle size={24} style={{ color: 'var(--ep-contested)', marginBottom: 12 }} />
          <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 8 }}>Module failed to render</div>
          <div style={{ fontSize: 11, marginBottom: 16, maxWidth: 400, textAlign: 'center' }}>
            {this.state.error?.message || 'Unknown error'}
          </div>
          <button onClick={() => this.setState({ hasError: false, error: null })}
            style={{
              padding: '8px 16px', background: 'var(--accent)', color: 'var(--accent-foreground)',
              border: 'none', borderRadius: 4, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6
            }}>
            <RefreshCw size={12} /> Retry
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}