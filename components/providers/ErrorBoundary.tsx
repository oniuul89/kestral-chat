'use client';

import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import {
  extractErrorDescriptor,
  isBrowserExtensionError,
} from '@/lib/browser/extension-errors';
import { isFirestoreQuotaError } from '@/lib/firebase/read-optimization';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  private handleWindowError = (event: ErrorEvent): void => {
    const descriptor = extractErrorDescriptor(event.error, {
      filename: event.filename || '',
      message: event.message || '',
      appOrigin: typeof window !== 'undefined' ? window.location.origin : '',
    });

    if (isBrowserExtensionError(descriptor)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };

  private handleUnhandledRejection = (event: PromiseRejectionEvent): void => {
    const descriptor = extractErrorDescriptor(event.reason, {
      appOrigin: typeof window !== 'undefined' ? window.location.origin : '',
    });

    if (isBrowserExtensionError(descriptor)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };

  componentDidMount(): void {
    window.addEventListener('error', this.handleWindowError, true);
    window.addEventListener('unhandledrejection', this.handleUnhandledRejection, true);
  }

  componentWillUnmount(): void {
    window.removeEventListener('error', this.handleWindowError, true);
    window.removeEventListener('unhandledrejection', this.handleUnhandledRejection, true);
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Kestrel ErrorBoundary caught:', error, info);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const quotaExceeded = isFirestoreQuotaError(this.state.message);

    let friendly = this.state.message;
    try {
      const parsed = JSON.parse(this.state.message) as { error?: string; operationType?: string };
      if (parsed.error) {
        friendly = parsed.error;
      }
    } catch {
      // keep raw message
    }

    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-workspace)] p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[var(--status-danger)]/10 text-[var(--status-danger)] flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="font-display text-lg font-bold text-[var(--text-primary)]">
                {quotaExceeded ? 'Daily database limit reached' : 'Something went wrong'}
              </h1>
              <p className="text-xs text-[var(--text-secondary)]">
                {quotaExceeded
                  ? 'Firestore free-tier daily read quota has been reached for this database.'
                  : 'Kestrel encountered a connection or permission error.'}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 text-xs text-[var(--text-secondary)] break-words">
            {quotaExceeded
              ? 'This free-tier Firestore database resets its daily read quota automatically at midnight Pacific Time (UTC-8 / ~1:00–2:00 PM Bangladesh Time). Reload after reset to continue.'
              : friendly}
          </div>

          <button
            type="button"
            onClick={() => {
              this.setState({ hasError: false, message: '' });
              window.location.reload();
            }}
            className="w-full h-10 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Reload Kestrel
          </button>
        </div>
      </div>
    );
  }
}
