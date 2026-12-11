import * as React from 'react'

import { sanitizeSvg } from '../lib/sanitize-svg'
import { MarkdownCodeBlock } from './markdown-code-block'

function SvgDiagram({ source }: { source: string }) {
  const svg = React.useMemo(() => {
    const clean = sanitizeSvg(source.trim())
    return clean.trimStart().startsWith('<svg') ? clean : undefined
  }, [source])

  if (svg === undefined) {
    return (
      <>
        <MarkdownCodeBlock code={source} language="svg" />
        <p className="text-meta">Diagram could not be rendered.</p>
      </>
    )
  }

  return (
    <figure className="not-prose my-4 min-w-0 overflow-x-auto rounded-md border border-border bg-card p-4 text-foreground">
      <div
        aria-hidden="true"
        className="mx-auto max-w-full [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-h-96 [&_svg]:max-w-full"
        dangerouslySetInnerHTML={{ __html: svg }}
      />
      <figcaption className="sr-only">SVG diagram source: {source}</figcaption>
    </figure>
  )
}

export { SvgDiagram }
