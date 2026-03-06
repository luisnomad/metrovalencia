import { Component, type ErrorInfo, type ReactNode } from "react";

type AppErrorBoundaryProps = {
  children: ReactNode;
};

type AppErrorBoundaryState = {
  hasError: boolean;
};

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = {
    hasError: false,
  };

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("MetroVLC app crash", error, errorInfo);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <main className="app-shell app-shell-crash">
        <section className="app-main">
          <div className="topbar">
            <div className="topbar-brand">
              <h1 style={{ letterSpacing: "0.1em", textTransform: "uppercase" }}>MetroVLC</h1>
              <span className="status-chip is-offline">OFFLINE</span>
            </div>
          </div>
          <section className="app-crash-panel">
            <h2>Sin conexion</h2>
            <p>La aplicacion ha sufrido un error inesperado. Recarga la pagina para volver a intentarlo.</p>
          </section>
        </section>
      </main>
    );
  }
}
