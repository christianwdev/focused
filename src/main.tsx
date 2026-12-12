import React from 'react';
import ReactDOM from 'react-dom/client';
import { ActionMenus } from './components/ActionMenu';
import { App } from './App';
import { MiniDrawerPopup } from './MiniDrawerPopup';
import './styles/index.css';

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: string | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(err: Error) {
    return { error: err?.message || 'Unexpected UI error' };
  }
  render() {
    if (this.state.error) {
      return (
        <div className="app-shell error-boundary-shell">
          <div className="error-boundary-title">Focused recovered from a UI error</div>
          <div className="error-boundary-msg">{this.state.error}</div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => this.setState({ error: null })}
          >
            Reload view
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

const rootEl = document.getElementById('root');

const isMiniDrawerPopup = new URLSearchParams(window.location.search).get('view') === 'mini-drawer';

if (rootEl) {
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <ErrorBoundary>
        <ActionMenus>{isMiniDrawerPopup ? <MiniDrawerPopup /> : <App />}</ActionMenus>
      </ErrorBoundary>
    </React.StrictMode>,
  );
}
