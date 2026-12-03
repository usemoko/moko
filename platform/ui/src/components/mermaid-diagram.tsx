'use client'

import * as React from 'react'

import { sanitizeMermaidSvg } from '../lib/sanitize-mermaid-svg'
import { MarkdownCodeBlock } from './markdown-code-block'

let renderQueue: Promise<void> = Promise.resolve()
let mermaidInitialized = false

function renderMermaid(source: string, id: string) {
  const task = renderQueue.then(async () => {
    const { default: mermaid } = await import('mermaid')
    if (!mermaidInitialized) {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        htmlLabels: false,
        theme: 'base',
      })
      mermaidInitialized = true
    }
    const styles = getComputedStyle(document.documentElement)
    mermaid.mermaidAPI.updateSiteConfig({
      themeVariables: {
        background: styles.getPropertyValue('--background').trim(),
        primaryTextColor: styles.getPropertyValue('--foreground').trim(),
        secondaryTextColor: styles.getPropertyValue('--foreground').trim(),
        tertiaryTextColor: styles.getPropertyValue('--muted-foreground').trim(),
        lineColor: styles.getPropertyValue('--border').trim(),
        primaryColor: styles.getPropertyValue('--muted').trim(),
        secondaryColor: styles.getPropertyValue('--card').trim(),
        tertiaryColor: styles.getPropertyValue('--background').trim(),
        fontFamily: getComputedStyle(document.body).fontFamily,
      },
    })
    await mermaid.parse(source)
    const { svg } = await mermaid.render(id, source)
    return sanitizeMermaidSvg(svg)
  })
  renderQueue = task.then(
    () => {},
    () => {},
  )
  return task
}

function MermaidDiagram({ source }: { source: string }) {
  const reactId = React.useId().replaceAll(':', '-')
  const renderNumber = React.useRef(0)
  const [result, setResult] = React.useState<{ svg: string; dark: boolean; source: string }>()
  const [failed, setFailed] = React.useState(false)

  React.useEffect(() => {
    let cancelled = false
    const render = (): void => {
      const dark = document.documentElement.classList.contains('dark')
      const id = `mermaid-${reactId}-${++renderNumber.current}`
      setFailed(false)
      setResult(undefined)
      void renderMermaid(source, id)
        .then((svg) => {
          if (!cancelled) setResult({ svg, dark, source })
        })
        .catch(() => {
          if (!cancelled) setFailed(true)
        })
    }
    const observer = new MutationObserver(render)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    render()
    return () => {
      cancelled = true
      observer.disconnect()
    }
  }, [reactId, source])

  const dark =
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  const currentSvg = result?.dark === dark && result.source === source ? result.svg : undefined
  if (failed && currentSvg === undefined) {
    return (
      <>
        <MarkdownCodeBlock code={source} language="mermaid" />
        <p className="text-meta">Diagram could not be rendered.</p>
      </>
    )
  }

  return (
    <figure className="not-prose my-4 min-w-0 overflow-x-auto rounded-md border border-border bg-card p-4">
      {currentSvg ? (
        <div aria-hidden="true" dangerouslySetInnerHTML={{ __html: currentSvg }} />
      ) : (
        <p role="status" className="text-meta">
          Rendering diagram…
        </p>
      )}
      <figcaption className="sr-only">Mermaid diagram source: {source}</figcaption>
    </figure>
  )
}

export { MermaidDiagram }
