import '@moko/ui/globals.css'
import './styles.css'
import './picker.css'
import { NativeSelect, NativeSelectOption } from '@moko/ui/components/native-select'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'

import { balanced } from './balanced'
import { focusModes } from './focus-modes'
import { readingFirst } from './reading-first'
import type { Scenario } from './workspace'

const variants = [balanced, readingFirst, focusModes]
const requested = Number(new URLSearchParams(location.search).get('v'))

function Harness() {
  const [current, setCurrent] = useState(requested >= 1 && requested <= 3 ? requested - 1 : 0)
  const [revision, setRevision] = useState(0)
  const [scenario, setScenario] = useState<Scenario>('normal')
  const [longContent, setLongContent] = useState(false)
  const [width, setWidth] = useState('auto')
  const [actualWidth, setActualWidth] = useState(0)
  const picker = useRef<HTMLElement>(null)
  const highlight = useRef<HTMLSpanElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const Component = variants[current].component

  const choose = useCallback((index: number) => {
    setCurrent(index)
    setRevision((value) => value + 1)
    setScenario('normal')
    setLongContent(false)
  }, [])

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setActualWidth(Math.round(entry.contentRect.width)),
    )
    observer.observe(stage.current!)
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    function moveHighlight() {
      const item =
        picker.current!.querySelectorAll<HTMLButtonElement>('.proto-picker-item')[current]
      highlight.current!.style.width = `${item.offsetWidth}px`
      highlight.current!.style.transform = `translateX(${item.offsetLeft}px)`
    }
    moveHighlight()
    window.addEventListener('resize', moveHighlight)
    const url = new URL(location.href)
    url.searchParams.set('v', String(current + 1))
    history.replaceState(null, '', url)
    return () => window.removeEventListener('resize', moveHighlight)
  }, [current])

  useEffect(() => {
    const frame = requestAnimationFrame(() =>
      requestAnimationFrame(() => picker.current?.setAttribute('data-ready', '')),
    )
    return () => cancelAnimationFrame(frame)
  }, [])

  useEffect(() => {
    let frame = 0
    function positionPicker() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const overlaps = [
          ...document.querySelectorAll(
            '[data-slot="dialog-content"], [data-slot="alert-dialog-content"]',
          ),
        ].some((popup) => popup.getBoundingClientRect().bottom > window.innerHeight - 64)
        if (picker.current) {
          if (overlaps) picker.current.dataset.position = 'top'
          else delete picker.current.dataset.position
        }
      })
    }
    const observer = new MutationObserver(positionPicker)
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-open', 'data-closed'],
    })
    window.addEventListener('resize', positionPicker)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', positionPicker)
    }
  }, [])

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable) return
      if (
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        target.closest('[role="dialog"], [role="alertdialog"]')
      )
        return
      const num = Number(event.key)
      if (num >= 1 && num <= variants.length) choose(num - 1)
      else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault()
        choose((current + (event.key === 'ArrowRight' ? 1 : 2)) % 3)
      } else if (event.key.toLowerCase() === 'r') choose(current)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [current, choose])

  return (
    <>
      <header className="lab-bar">
        <div className="lab-title">
          <span className="lab-dot" /> INTERACTION LAB <span>/ Moko workspace</span>
        </div>
        <div className="lab-controls">
          <label htmlFor="scenario">State</label>
          <NativeSelect
            id="scenario"
            size="sm"
            value={scenario}
            onChange={(event) => setScenario(event.target.value as Scenario)}
          >
            {Object.entries({
              normal: 'Ready',
              loading: 'Content loading',
              'content-error': 'Content failed',
              'progress-error': 'Next Progress save fails',
              'provider-error': 'Provider failed',
              starting: 'Harness starting',
              offline: 'Disconnected',
              'diagram-flowchart': 'Diagram: flowchart',
              'diagram-sequence': 'Diagram: sequence',
              'diagram-error': 'Diagram: render failed',
              'diagram-unsupported': 'Diagram: unsupported type',
              'background-reply': 'Long-running reply',
              'history-summarized': 'Older history summarized',
              'history-unsaved': 'Local history save failed',
              'content-changed': 'Topic content changed',
              'context-error': 'Context does not fit',
            }).map(([value, label]) => (
              <NativeSelectOption key={value} value={value}>
                {label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <label htmlFor="preview-width">Width</label>
          <NativeSelect
            id="preview-width"
            size="sm"
            value={width}
            onChange={(event) => setWidth(event.target.value)}
          >
            {['auto', '1440', '1280', '1024'].map((value) => (
              <NativeSelectOption key={value} value={value}>
                {value === 'auto' ? 'Browser' : `${value}px`}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <label className="check-label">
            <input
              type="checkbox"
              checked={longContent}
              onChange={(event) => setLongContent(event.target.checked)}
            />{' '}
            Long article
          </label>
          <output aria-label="Actual workspace width">{actualWidth}px actual</output>
        </div>
      </header>
      <div className="preview-scroll">
        <div id="stage" ref={stage} style={{ width: width === 'auto' ? '100%' : `${width}px` }}>
          <Component
            key={`${current}-${revision}`}
            scenario={scenario}
            setScenario={setScenario}
            longContent={longContent}
          />
        </div>
      </div>
      <footer className="lab-caption">
        <span>{variants[current].note}</span>
        <span>Simulated data · no API calls · switching variants resets the demo</span>
      </footer>
      <nav className="proto-picker" aria-label="Prototype variants" ref={picker}>
        <span className="proto-picker-highlight" aria-hidden="true" ref={highlight} />
        {variants.map((variant, index) => (
          <button
            key={variant.name}
            className="proto-picker-item"
            data-active={index === current ? '' : undefined}
            aria-current={index === current ? 'true' : undefined}
            onClick={() => choose(index)}
          >
            {variant.name}
          </button>
        ))}
      </nav>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<Harness />)
