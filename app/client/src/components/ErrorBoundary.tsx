'use client'
import { Component, type ReactNode, type ErrorInfo } from 'react'
import { DefaultErrorFallback } from './DefaultErrorFallback'

interface ErrorBoundaryProps {
  children: ReactNode
  fallback?: ReactNode | ((error: Error, reset: () => void) => ReactNode)
  onError?: (error: Error, errorInfo: ErrorInfo) => void
  /** Quando muda, o erro sai da tela: o endereço da página, por exemplo. */
  resetKey?: unknown
}

interface ErrorBoundaryState {
  hasError: boolean
  error: Error | null
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, error: null }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('[FluxStack] Erro num componente:', error, errorInfo.componentStack)
    this.props.onError?.(error, errorInfo)
  }

  componentDidUpdate({ resetKey }: ErrorBoundaryProps) {
    if (this.state.hasError && resetKey !== this.props.resetKey) this.reset()
  }

  reset = () => {
    this.setState({ hasError: false, error: null })
  }

  render() {
    if (this.state.hasError && this.state.error) {
      if (typeof this.props.fallback === 'function') {
        return this.props.fallback(this.state.error, this.reset)
      }
      if (this.props.fallback) {
        return this.props.fallback
      }
      return <DefaultErrorFallback error={this.state.error} onReset={this.reset} />
    }
    return this.props.children
  }
}
