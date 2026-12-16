import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { AppShell } from '../../components/app-shell'
import { ContextPanel } from '../../components/context-panel'
import { usePathState } from './data'
import type { PathState } from './data'
import { FakeSidebar, PanelStub, ProjectIntro, Toast } from './parts'
import { FrontierPage, FrontierPanel, ListPage, ListPanel, MapPage, MapPanel } from './variants'

function Screen({
  s,
  Page,
  Panel,
}: {
  s: PathState
  Page: (p: { s: PathState }) => React.ReactNode
  Panel: (p: { s: PathState }) => React.ReactNode
}) {
  const [panel, setPanel] = useState(true)
  return (
    <>
      <AppShell
        sidebar={<FakeSidebar />}
        header={undefined}
        panel={
          <ContextPanel open={panel} title="Teaching" onClose={() => setPanel(false)} width="22rem">
            <Panel s={s} />
            <PanelStub />
          </ContextPanel>
        }
      >
        <ProjectIntro onTeaching={() => setPanel((p) => !p)} />
        <Page s={s} />
      </AppShell>
      <Toast text={s.toast} />
    </>
  )
}

function Root({ index }: { index: number }) {
  const s = usePathState()
  const v = VARIANTS[index]!
  return <Screen s={s} Page={v.Page} Panel={v.Panel} />
}

const VARIANTS = [
  { name: 'Layered list', Page: ListPage, Panel: ListPanel },
  { name: 'Map', Page: MapPage, Panel: MapPanel },
  { name: 'Frontier', Page: FrontierPage, Panel: FrontierPanel },
]

const PICKER_CSS = `
.proto-picker{position:fixed;bottom:24px;left:50%;transform:translateX(-50%);z-index:2147483647;display:flex;align-items:center;gap:2px;padding:4px;border-radius:999px;background:rgba(10,10,10,.82);-webkit-backdrop-filter:blur(12px) saturate(1.4);backdrop-filter:blur(12px) saturate(1.4);box-shadow:0 0 0 1px rgba(255,255,255,.08) inset,0 8px 24px rgba(0,0,0,.24),0 2px 6px rgba(0,0,0,.12);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:13px;line-height:1;-webkit-font-smoothing:antialiased;user-select:none;-webkit-user-select:none}
.proto-picker-highlight{position:absolute;top:4px;left:0;height:28px;border-radius:999px;background:rgba(255,255,255,.12)}
.proto-picker[data-ready] .proto-picker-highlight{transition:transform 250ms cubic-bezier(.23,1,.32,1),width 250ms cubic-bezier(.23,1,.32,1)}
@media (prefers-reduced-motion:reduce){.proto-picker[data-ready] .proto-picker-highlight{transition:none}}
.proto-picker-item{position:relative;display:flex;align-items:center;height:28px;padding:0 12px;border:0;border-radius:999px;background:transparent;color:rgba(255,255,255,.55);font:inherit;cursor:pointer;transition:color 150ms ease-out,transform 160ms cubic-bezier(.23,1,.32,1)}
@media (hover:hover) and (pointer:fine){.proto-picker-item:hover{color:rgba(255,255,255,.85)}}
.proto-picker-item:active{transform:scale(.97)}
.proto-picker-item:focus-visible{outline:2px solid rgba(255,255,255,.4);outline-offset:2px}
.proto-picker-item[data-active]{color:#fff}
.proto-picker[data-position='top']{bottom:auto;top:24px}
`
function initialIndex(): number {
  const v = Number.parseInt(new URLSearchParams(location.search).get('v') ?? '', 10)
  return v >= 1 && v <= VARIANTS.length ? v - 1 : 0
}

export function PathProgressPrototype() {
  const [current, setCurrent] = useState(initialIndex)
  const navRef = useRef<HTMLElement>(null)
  const highlightRef = useRef<HTMLSpanElement>(null)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])
  const [ready, setReady] = useState(false)

  const select = useCallback((i: number): void => {
    if (i < 0 || i >= VARIANTS.length) return
    setCurrent(i)
    const url = new URL(location.href)
    url.searchParams.set('v', String(i + 1))
    history.replaceState(history.state, '', url)
  }, [])

  const moveHighlight = useCallback((): void => {
    const el = itemRefs.current[current]
    const hl = highlightRef.current
    if (!el || !hl) return
    hl.style.width = `${el.offsetWidth}px`
    hl.style.transform = `translateX(${el.offsetLeft}px)`
  }, [current])

  useLayoutEffect(moveHighlight, [moveHighlight])
  useEffect(() => {
    window.addEventListener('resize', moveHighlight)
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setReady(true)))
    return () => {
      window.removeEventListener('resize', moveHighlight)
      cancelAnimationFrame(id)
    }
  }, [moveHighlight])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const t = e.target as HTMLElement
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const num = Number.parseInt(e.key, 10)
      if (num >= 1 && num <= VARIANTS.length) select(num - 1)
      else if (e.key === 'ArrowRight') select((current + 1) % VARIANTS.length)
      else if (e.key === 'ArrowLeft') select((current - 1 + VARIANTS.length) % VARIANTS.length)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [current, select])

  return (
    <>
      <style>{PICKER_CSS}</style>
      <Root index={current} />
      <nav
        ref={navRef}
        className="proto-picker"
        aria-label="Prototype variants"
        data-position="top"
        {...(ready ? { 'data-ready': '' } : {})}
      >
        <span ref={highlightRef} className="proto-picker-highlight" aria-hidden="true" />
        {VARIANTS.map((v, i) => (
          <button
            key={v.name}
            ref={(el) => {
              itemRefs.current[i] = el
            }}
            type="button"
            className="proto-picker-item"
            {...(i === current ? { 'data-active': '', 'aria-current': 'true' as const } : {})}
            onClick={() => select(i)}
          >
            {v.name}
          </button>
        ))}
      </nav>
    </>
  )
}
