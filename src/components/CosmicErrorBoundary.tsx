import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RefreshCw, ShieldAlert } from 'lucide-react';
import { reportCosmicError } from '../services/telemetryService.ts';

interface CosmicErrorBoundaryProps {
  children: ReactNode;
}

interface CosmicErrorBoundaryState {
  hasError: boolean;
  message: string | null;
}

export class CosmicErrorBoundary extends Component<
  CosmicErrorBoundaryProps,
  CosmicErrorBoundaryState
> {
  constructor(props: CosmicErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: null };
  }

  static getDerivedStateFromError(error: Error): CosmicErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    reportCosmicError(error, `react_boundary:${info.componentStack?.slice(0, 60) || 'root'}`);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-[100dvh] w-screen items-center justify-center bg-[#060913] px-5 text-slate-100">
          <div className="w-full max-w-md rounded-2xl border border-red-500/35 bg-[#101627] p-6 text-center shadow-2xl">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-red-500/35 bg-red-500/15 text-red-300">
              <ShieldAlert className="h-6 w-6" />
            </div>
            <h1 className="font-display text-base font-bold text-white">
              COSMIC AI Recovery
            </h1>
            <p className="mt-2 text-xs leading-relaxed text-slate-300">
              Something went wrong while rendering the interface. Your saved chats are safe.
            </p>
            {this.state.message && (
              <p className="mt-2 rounded-lg border border-white/10 bg-black/30 px-3 py-2 font-mono text-[11px] text-red-200 break-words">
                {this.state.message}
              </p>
            )}
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-sky-400"
            >
              <RefreshCw className="h-4 w-4" />
              <span>Reload App</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
