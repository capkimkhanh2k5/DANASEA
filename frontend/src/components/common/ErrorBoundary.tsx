import React, { Component, type ErrorInfo, type ReactNode } from 'react';
import { RotateCcw, AlertTriangle } from 'lucide-react';
import { useLanguageStore } from '../../store/useLanguageStore';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

function isChunkLoadError(error: Error | null): boolean {
  if (!error) return false;
  return (
    error.message?.includes('Failed to fetch dynamically imported module') ||
    error.message?.includes('Importing a module script failed') ||
    error.name === 'ChunkLoadError'
  );
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    if (import.meta.env.DEV) {
      console.error('[DANASEA ErrorBoundary] Caught render error:', error, errorInfo);
    }

    if (isChunkLoadError(error) && !sessionStorage.getItem('danasea_chunk_reload_retry')) {
      sessionStorage.setItem('danasea_chunk_reload_retry', '1');
      window.location.reload();
    }
  }

  private handleReload = () => {
    sessionStorage.removeItem('danasea_chunk_reload_retry');
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      const isEn = useLanguageStore.getState().language === 'en';
      const chunkError = isChunkLoadError(this.state.error);
      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6 select-none">
          <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200/90 p-6 shadow-md text-center">
            <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200/80 text-amber-600 flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h2 className="text-base font-semibold text-slate-900 mb-1.5">
              {chunkError
                ? isEn
                  ? 'A new version is available'
                  : 'Có phiên bản mới của hệ thống'
                : isEn
                  ? 'Something went wrong'
                  : 'Đã xảy ra lỗi hiển thị'}
            </h2>
            <p className="text-xs text-slate-500 mb-5 leading-relaxed">
              {chunkError
                ? isEn
                  ? 'Please reload the page to load the latest application assets.'
                  : 'Vui lòng tải lại trang để cập nhật tài nguyên mới nhất.'
                : isEn
                  ? 'An unexpected error interrupted this screen. Reload the page to try again.'
                  : 'Một lỗi không mong muốn đã xảy ra trên màn hình này. Vui lòng tải lại trang.'}
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors duration-150 cursor-pointer shadow-sm w-full"
            >
              <RotateCcw className="w-4 h-4" />
              <span>{isEn ? 'Reload page' : 'Tải lại trang'}</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
