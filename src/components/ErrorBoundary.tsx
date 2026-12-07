import React from 'react';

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

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let readable = error.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(readable) as { error?: string };
      if (parsed?.error) {
        readable = parsed.error;
      }
    } catch {
      // plain text error message
    }
    return { hasError: true, message: readable };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[Chorally ErrorBoundary]', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#FAF8F4] dark:bg-[#121110] p-6 text-[#1C1917] dark:text-[#F5F1E8]">
          <div className="max-w-md w-full rounded-2xl border border-[#E4DDD1] dark:border-[#2C2825] bg-[#F5F1E9] dark:bg-[#191714] p-6 space-y-4">
            <h1 className="font-serif text-2xl font-medium">Sync interrupted</h1>
            <p className="text-sm text-[#57534E] dark:text-[#A8A095] leading-relaxed">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[44px] px-4 rounded-lg bg-[#7F1D1D] dark:bg-[#D4A259] text-[#FAF8F4] dark:text-[#121110] text-sm font-medium cursor-pointer"
            >
              Reload Chorally
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
