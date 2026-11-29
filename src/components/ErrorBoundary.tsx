import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import type { AppLanguage } from '@shared/types';

interface ErrorBoundaryProps {
  lang: AppLanguage;
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering error.',
    };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Error captured in state for graceful recovery UI
  }

  private handleRecover = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isEn = this.props.lang === 'en';
    return (
      <div className="empty-state" style={{ marginTop: 24 }}>
        <AlertTriangle size={28} color="var(--status-danger)" />
        <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--ink-primary)' }}>
          {isEn ? 'Something went wrong in this view' : 'Bu görünümde beklenmeyen bir hata oluştu'}
        </div>
        <div className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)', maxWidth: 520 }}>
          {this.state.errorMessage}
        </div>
        <button className="btn btn-sm btn-primary" onClick={this.handleRecover}>
          <RotateCcw size={13} />
          {isEn ? 'Reload View' : 'Görünümü Yenile'}
        </button>
      </div>
    );
  }
}
