import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './styles.css';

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
        <div
          className="app-shell"
          style={{ alignItems: 'center', justifyContent: 'center', padding: 16, gap: 8 }}
        >
          <div style={{ fontSize: 12, color: '#fb7185' }}>Focused recovered from a UI error</div>
          <div style={{ fontSize: 11, color: '#8e96a6', textAlign: 'center' }}>
            {this.state.error}
          </div>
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

if (rootEl) {
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </React.StrictMode>,
  );
}
