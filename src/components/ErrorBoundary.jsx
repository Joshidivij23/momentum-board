import { Component } from 'react';

/**
 * If anything in the app throws while rendering, show a calm recovery screen instead of a blank page.
 * Board data lives in localStorage and on the server; this screen never touches either.
 */
export default class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('Momentum Board crashed:', error, info?.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <main className="crash">
        <div className="crash-box" role="alert">
          <h1>Something broke on this screen</h1>
          <p className="muted">
            Your board is safe: cards, done marks and postings are saved on this device and on the board server. Reloading
            usually fixes it.
          </p>
          <pre className="crash-detail">{String(this.state.error?.message ?? this.state.error)}</pre>
          <div className="modal-actions">
            <button className="btn" onClick={() => this.setState({ error: null })}>
              Try again
            </button>
            <button className="btn btn-primary" onClick={() => window.location.reload()}>
              Reload
            </button>
          </div>
        </div>
      </main>
    );
  }
}
