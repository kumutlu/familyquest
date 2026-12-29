import React, { useEffect } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { SharedTabletPage } from './SharedTabletPage';
import './sharedTabletCompat.css';

interface ErrorBoundaryState {
  hasError: boolean;
}

class TabletErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(): void {
    /* Error UI is rendered directly to prevent a blank white screen. */
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          data-testid="tablet-error-boundary"
          className="qt-root qt-fallback-wrap"
        >
          <div className="qt-panel qt-fallback-card">
            <h1 className="qt-fallback-title">Queki Kitchen Tablet</h1>
            <p className="qt-fallback-text">
              The tablet screen encountered a display error. Please reload.
              <br />
              Tablet ekranı yüklenirken bir hata oluştu. Lütfen yeniden yükleyin.
            </p>
            <button
              type="button"
              className="qt-cta-amber qt-fallback-btn"
              onClick={() => window.location.reload()}
            >
              Reload / Yenile
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function SharedTabletEntry() {
  useEffect(() => {
    document.documentElement.classList.add('queki-tablet-mode');
    (window as unknown as { __QUEKI_TABLET_MOUNTED__?: boolean }).__QUEKI_TABLET_MOUNTED__ = true;
  }, []);

  return (
    <TabletErrorBoundary>
      <BrowserRouter>
        <SharedTabletPage />
      </BrowserRouter>
    </TabletErrorBoundary>
  );
}

export default SharedTabletEntry;
