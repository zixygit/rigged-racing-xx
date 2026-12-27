import React from 'react'

/**
 * Top-level error boundary providing recoverable Reload / Back to Menu actions.
 */
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false, message: '' }
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, message: error?.message || 'Unexpected rendering error.' }
  }

  componentDidCatch(error) {
    console.error('Tide Rush UI error boundary:', error)
  }

  render() {
    if (!this.state.hasError) return this.props.children
    return (
      <div className="modalScrim">
        <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="err-title">
          <div className="kicker">Recovery</div>
          <h2 id="err-title">Something went wrong</h2>
          <p>{this.state.message}</p>
          <div className="btnRow">
            <button
              className="primaryBtn"
              onClick={() => {
                this.setState({ hasError: false, message: '' })
                this.props.onReset?.()
              }}
            >
              Back to Menu
            </button>
            <button className="ghostBtn" onClick={() => window.location.reload()}>
              Reload Page
            </button>
          </div>
        </div>
      </div>
    )
  }
}
