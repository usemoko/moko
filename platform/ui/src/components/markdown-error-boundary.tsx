import * as React from 'react'

interface MarkdownErrorBoundaryProps {
  text: string
  children: React.ReactNode
}

interface MarkdownErrorBoundaryState {
  failed: boolean
}

class MarkdownErrorBoundary extends React.Component<
  MarkdownErrorBoundaryProps,
  MarkdownErrorBoundaryState
> {
  state: MarkdownErrorBoundaryState = { failed: false }

  static getDerivedStateFromError(): MarkdownErrorBoundaryState {
    return { failed: true }
  }

  componentDidUpdate(previous: MarkdownErrorBoundaryProps) {
    if (previous.text !== this.props.text && this.state.failed) {
      this.setState({ failed: false })
    }
  }

  render() {
    if (this.state.failed) {
      return <pre className="whitespace-pre-wrap">{this.props.text}</pre>
    }
    return this.props.children
  }
}

export { MarkdownErrorBoundary }
