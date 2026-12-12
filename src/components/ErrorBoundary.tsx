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

    const copy: Record<AppLanguage, { title: string; reload: string }> = {
      tr: { title: 'Bu görünümde beklenmeyen bir hata oluştu', reload: 'Görünümü Yenile' },
      en: { title: 'Something went wrong in this view', reload: 'Reload View' },
      de: { title: 'In dieser Ansicht ist ein Fehler aufgetreten', reload: 'Ansicht neu laden' },
      es: { title: 'Ocurrió un error inesperado en esta vista', reload: 'Recargar vista' },
      fr: { title: 'Une erreur inattendue est survenue dans cette vue', reload: 'Recharger la vue' },
      pt: { title: 'Ocorreu um erro inesperado nesta visualização', reload: 'Recarregar visualização' },
    };
    const txt = copy[this.props.lang] ?? copy.en;
    return (
      <div className="empty-state" style={{ marginTop: 24 }}>
        <AlertTriangle size={28} color="var(--status-danger)" />
        <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--ink-primary)' }}>
          {txt.title}
        </div>
        <div className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)', maxWidth: 520 }}>
          {this.state.errorMessage}
        </div>
        <button className="btn btn-sm btn-primary" onClick={this.handleRecover}>
          <RotateCcw size={13} />
          {txt.reload}
        </button>
      </div>
    );
  }
}
