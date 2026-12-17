import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
}

interface State {
  error: Error | null
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Nevero: error de interfaz', error, info)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="reader-screen">
        <div className="reader-error" role="alert">
          <p>Algo falló al mostrar Nevero.</p>
          <p className="reader-error-detail">{this.state.error.message}</p>
          <div className="reader-error-actions">
            <button className="primary" onClick={() => window.location.reload()}>Recargar</button>
          </div>
        </div>
      </div>
    )
  }
}
