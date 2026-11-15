import { Alert, AlertDescription, AlertTitle } from '@moko/ui/components/alert'
import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@moko/ui/components/dialog'
import { Textarea } from '@moko/ui/components/textarea'
import { useEffect, useId, useRef, useState } from 'react'

type DiagramKind = 'flowchart' | 'sequence' | 'unsupported'
const examples = {
  flowchart: {
    title: 'A cache-aside read',
    summary:
      'The application checks the cache. A hit returns the cached value. A miss reads the database, saves a copy in the cache, then returns the value.',
    source: `flowchart TD
  A[Read request] --> B{Cache hit?}
  B -->|Yes| C[Return cached value]
  B -->|No| D[Read database]
  D --> E[Save value in cache]
  E --> F[Return value]`,
  },
  sequence: {
    title: 'Why a cached price can be stale',
    summary:
      'A reader caches a price of 10. An editor changes the database price to 12. Before the cache expires, the next reader still receives 10 from the cache; the database contains 12.',
    source: `sequenceDiagram
  participant R as Reader
  participant C as Cache
  participant D as Database
  R->>D: Read price
  D-->>R: Price = 10
  R->>C: Cache price = 10
  Note over D: Editor changes price to 12
  R->>C: Read before TTL expires
  C-->>R: Old price = 10`,
  },
  unsupported: {
    title: 'A cache entry timeline',
    summary:
      'A cache entry is created at time zero, remains reusable during its TTL, and expires after sixty seconds. Rendering this timeline type is outside the initial release support.',
    source: `timeline
  title Cache entry lifetime
  0 seconds : Entry created
  Before 60 seconds : Cached value can be reused
  60 seconds : Entry expires`,
  },
}
let initialized = false
async function renderFixture(id: string, source: string) {
  const { default: mermaid } = await import('mermaid')
  if (!initialized) {
    // Static fixtures only. This is not the production untrusted-content boundary.
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'neutral',
      fontFamily: 'Geist Variable, sans-serif',
      flowchart: { htmlLabels: false },
      maxTextSize: 20_000,
    })
    initialized = true
  }
  return mermaid.render(id, source)
}

export function MermaidDiagram({
  kind,
  forceFailure = false,
}: {
  kind: DiagramKind
  forceFailure?: boolean
}) {
  const id = `diagram-${useId().replaceAll(/[^a-z0-9]/giu, '')}`
  const example = examples[kind]
  const [svg, setSvg] = useState('')
  const [failed, setFailed] = useState(forceFailure)
  const [retried, setRetried] = useState(false)
  const [sourceOpen, setSourceOpen] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [zoom, setZoom] = useState(1)
  const expandButton = useRef<HTMLButtonElement>(null)
  const unsupported = kind === 'unsupported'

  useEffect(() => {
    if (unsupported || (forceFailure && !retried)) return
    let cancelled = false
    async function render() {
      try {
        const { svg: result } = await renderFixture(id, example.source)
        if (!cancelled) setSvg(result)
      } catch {
        if (!cancelled) setFailed(true)
      }
    }
    void render()
    return () => {
      cancelled = true
    }
  }, [id, example.source, unsupported, forceFailure, retried])

  return (
    <figure className="diagram-card">
      <figcaption>
        <strong>{example.title}</strong>
        <Badge variant="outline">
          {kind === 'sequence' ? 'Sequence' : kind === 'flowchart' ? 'Flowchart' : 'Source only'}
        </Badge>
      </figcaption>
      <p className="diagram-summary">{example.summary}</p>
      {unsupported || failed ? (
        <Alert className="diagram-fallback">
          <AlertTitle>
            {unsupported
              ? 'This diagram type is not supported yet'
              : 'Diagram could not be rendered'}
          </AlertTitle>
          <AlertDescription>
            The explanation and Mermaid source are still readable below.{' '}
            {failed && 'This is a simulated rendering failure.'}
          </AlertDescription>
          {failed && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setFailed(false)
                setRetried(true)
              }}
            >
              Retry diagram
            </Button>
          )}
        </Alert>
      ) : svg ? (
        <div
          className="diagram-preview"
          aria-hidden="true"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : (
        <output className="diagram-loading">Rendering diagram…</output>
      )}
      <div className="diagram-actions">
        <Button
          ref={expandButton}
          variant="outline"
          size="xs"
          disabled={!svg || failed}
          onClick={() => {
            setZoom(1)
            setExpanded(true)
          }}
        >
          Expand diagram
        </Button>
        {!unsupported && !failed && (
          <Button
            variant="ghost"
            size="xs"
            aria-expanded={sourceOpen}
            aria-controls={`${id}-source`}
            onClick={() => setSourceOpen(!sourceOpen)}
          >
            {sourceOpen ? 'Hide source' : 'Show source'}
          </Button>
        )}
      </div>
      {(sourceOpen || unsupported || failed) && (
        <Textarea
          id={`${id}-source`}
          aria-label={`Mermaid source for ${example.title}`}
          className="diagram-source"
          readOnly
          value={example.source}
        />
      )}
      <Dialog open={expanded} onOpenChange={setExpanded}>
        <DialogContent className="diagram-dialog" finalFocus={expandButton}>
          <DialogTitle>{example.title}</DialogTitle>
          <DialogDescription>{example.summary}</DialogDescription>
          <div className="diagram-zoom-controls">
            <Button
              variant="outline"
              size="sm"
              aria-label="Zoom out diagram"
              disabled={zoom <= 0.5}
              onClick={() => setZoom(Math.max(0.5, zoom - 0.25))}
            >
              −
            </Button>
            <output aria-label="Diagram zoom">{Math.round(zoom * 100)}%</output>
            <Button
              variant="outline"
              size="sm"
              aria-label="Zoom in diagram"
              disabled={zoom >= 3}
              onClick={() => setZoom(Math.min(3, zoom + 0.25))}
            >
              +
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setZoom(1)}>
              Reset zoom
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={sourceOpen}
              onClick={() => setSourceOpen(!sourceOpen)}
            >
              {sourceOpen ? 'Hide source' : 'Show source'}
            </Button>
          </div>
          <p className="diagram-scroll-help">
            Tab into the diagram area and use arrow keys to scroll when zoomed.
          </p>
          <section
            className="diagram-viewport"
            tabIndex={0}
            aria-label={`Scrollable diagram: ${example.title}`}
          >
            <div
              className="diagram-large"
              style={{ width: `${zoom * 100}%` }}
              aria-hidden="true"
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          </section>
          {sourceOpen && (
            <Textarea
              aria-label="Expanded Mermaid source"
              className="diagram-source"
              readOnly
              value={example.source}
            />
          )}
        </DialogContent>
      </Dialog>
    </figure>
  )
}
