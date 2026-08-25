import React from 'react';

interface Props {
  children: React.ReactNode;
  fallbackTitle?: string;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[TradeIntel ErrorBoundary]', error, info.componentStack);
  }

  handleRetry = (): void => {
    this.setState({ hasError: false, error: null });
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0B0E14] flex items-center justify-center p-6">
          <div className="max-w-sm w-full bg-[#111827] border border-[#262F3F] rounded-2xl p-6 text-center">
            <div className="text-4xl mb-3">⚠️</div>
            <h2 className="text-sm font-bold text-white mb-2">
              {this.props.fallbackTitle ?? 'TradeIntel Error'}
            </h2>
            <p className="text-xs text-slate-400 mb-4 leading-relaxed">
              Terjadi kesalahan tak terduga. Silakan coba lagi atau muat ulang extension.
            </p>
            {this.state.error && (
              <div className="mb-4 p-2.5 rounded-lg bg-[#0B0E14] border border-[#262F3F] text-left">
                <code className="text-[10px] text-rose-400 break-all">
                  {this.state.error.message}
                </code>
              </div>
            )}
            <button
              onClick={this.handleRetry}
              className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-all"
            >
              Coba Lagi
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
