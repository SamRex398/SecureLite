import { Component } from 'react';

/** Keeps a rendering error inside the page area, so the header, navigation and stop button stay usable. */
export default class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  // Moving to another screen or record clears the error.
  componentDidUpdate(previous) {
    if (this.state.error && previous.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div role="alert" className="panel p-6 max-w-2xl">
        <h1 className="text-xl font-bold mb-1">This screen couldn’t be shown</h1>
        <p className="text-muted mb-3">The rest of the app still works. Pick another item above, or reload.</p>
        <pre className="code-block mb-4">{error.message}</pre>
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>Reload</button>
      </div>
    );
  }
}
