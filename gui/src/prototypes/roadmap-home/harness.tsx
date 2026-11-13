/* oxlint-disable max-lines-per-function, max-statements, import/no-namespace, unicorn/prefer-global-this, unicorn/no-null, prefer-named-capture-group, require-unicode-regexp, unicorn/prefer-number-coercion -- picker markup/CSS/wiring follow PICKER.md verbatim; prototype surface deleted after variant selection */

import * as React from 'react'

export interface PrototypeVariant {
  name: string
  Component: React.ComponentType
}

const PICKER_CSS = `
.proto-picker {
  position: fixed;
  bottom: 24px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 2147483647;
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 4px;
  border-radius: 999px;
  background: rgba(10, 10, 10, 0.82);
  -webkit-backdrop-filter: blur(12px) saturate(1.4);
  backdrop-filter: blur(12px) saturate(1.4);
  box-shadow:
    0 0 0 1px rgba(255, 255, 255, 0.08) inset,
    0 8px 24px rgba(0, 0, 0, 0.24),
    0 2px 6px rgba(0, 0, 0, 0.12);
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  font-size: 13px;
  line-height: 1;
  -webkit-font-smoothing: antialiased;
  user-select: none;
  -webkit-user-select: none;
}

.proto-picker-highlight {
  position: absolute;
  top: 4px;
  left: 0;
  height: 28px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.12);
  will-change: transform;
}

/* The slide is enabled only after first paint (data-ready), so load doesn't animate. */
.proto-picker[data-ready] .proto-picker-highlight {
  transition:
    transform 250ms cubic-bezier(0.23, 1, 0.32, 1),
    width 250ms cubic-bezier(0.23, 1, 0.32, 1);
}

@media (prefers-reduced-motion: reduce) {
  .proto-picker[data-ready] .proto-picker-highlight {
    transition: none;
  }
}

.proto-picker-item {
  position: relative; /* sits above the highlight */
  display: flex;
  align-items: center;
  height: 28px;
  padding: 0 12px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: rgba(255, 255, 255, 0.55);
  font: inherit;
  cursor: pointer;
  transition: color 150ms ease-out;
}

.proto-picker-item:hover {
  color: rgba(255, 255, 255, 0.85);
}

.proto-picker-item:active {
  transform: scale(0.97);
}

.proto-picker-item:focus-visible {
  outline: 2px solid rgba(255, 255, 255, 0.4);
  outline-offset: 2px;
}

.proto-picker-item[data-active] {
  color: #fff;
}

.proto-picker-divider {
  width: 1px;
  height: 16px;
  margin: 0 4px;
  background: rgba(255, 255, 255, 0.12);
}

.proto-picker-replay {
  padding: 0 10px;
  font-size: 14px;
}

.proto-picker[data-position='top'] {
  bottom: auto;
  top: 24px;
}

@keyframes proto-rise {
  from { opacity: 0; transform: translateY(10px); }
  to { opacity: 1; transform: none; }
}
@keyframes proto-grow-x {
  from { transform: scaleX(0); }
}
@keyframes proto-grow-y {
  from { transform: scaleY(0); }
}
.proto-rise {
  animation: proto-rise 280ms cubic-bezier(0.22, 1, 0.36, 1) both;
  animation-delay: var(--proto-delay, 0ms);
}
.proto-grow-x {
  transform-origin: left center;
  animation: proto-grow-x 450ms cubic-bezier(0.22, 1, 0.36, 1) both;
  animation-delay: var(--proto-delay, 0ms);
}
.proto-grow-y {
  transform-origin: center top;
  animation: proto-grow-y 600ms cubic-bezier(0.22, 1, 0.36, 1) both;
  animation-delay: var(--proto-delay, 0ms);
}
@media (prefers-reduced-motion: reduce) {
  .proto-rise, .proto-grow-x, .proto-grow-y { animation: none; }
}
`

export function PrototypePicker({ variants }: { variants: PrototypeVariant[] }) {
  const [current, setCurrent] = React.useState<number>(() => {
    const fromUrl = parseInt(new URLSearchParams(window.location.search).get('v') ?? '', 10)
    const zeroBased = (fromUrl || 1) - 1
    return Math.min(Math.max(zeroBased, 0), variants.length - 1)
  })
  const [mountKey, setMountKey] = React.useState(0)
  const [ready, setReady] = React.useState(false)

  const itemRefs = React.useRef<(HTMLButtonElement | null)[]>([])
  const highlightRef = React.useRef<HTMLSpanElement>(null)

  const moveHighlight = React.useCallback((index: number) => {
    const el = itemRefs.current[index]
    const highlight = highlightRef.current
    if (!el || !highlight) {
      return
    }
    highlight.style.width = `${el.offsetWidth}px`
    highlight.style.transform = `translateX(${el.offsetLeft}px)`
  }, [])

  const setActive = React.useCallback(
    (i: number) => {
      if (i < 0 || i >= variants.length) {
        return
      }
      setCurrent(i)
      setMountKey((k) => k + 1)
      const url = new URL(window.location.href)
      url.searchParams.set('v', String(i + 1))
      window.history.replaceState(null, '', url)
    },
    [variants.length],
  )

  // Highlight measurement: on every current change, re-measure in a layout effect.
  React.useLayoutEffect(() => {
    moveHighlight(current)
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- re-measure after each re-mount (mountKey) and variant-count change
  }, [current, variants.length, mountKey, moveHighlight])

  // Re-measure on resize.
  React.useEffect(() => {
    const onResize = () => moveHighlight(current)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [current, moveHighlight])

  // Enable the slide only after first paint.
  React.useEffect(() => {
    let raf2 = 0
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setReady(true))
    })
    return () => {
      cancelAnimationFrame(raf1)
      cancelAnimationFrame(raf2)
    }
  }, [])

  // Keyboard controls.
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (
        target &&
        (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)
      ) {
        return
      }
      if (e.metaKey || e.ctrlKey || e.altKey) {
        return
      }
      const num = parseInt(e.key, 10)
      if (!Number.isNaN(num) && num >= 1 && num <= variants.length) {
        setActive(num - 1)
      } else if (e.key === 'ArrowRight') {
        setActive((current + 1) % variants.length)
      } else if (e.key === 'ArrowLeft') {
        setActive((current - 1 + variants.length) % variants.length)
      } else if (e.key === 'r' || e.key === 'R') {
        setMountKey((k) => k + 1)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [current, variants.length, setActive])

  const active = variants[current]
  if (!active) {
    return null
  }

  return (
    <>
      <style>{PICKER_CSS}</style>
      <div className="min-h-screen bg-background text-foreground">
        <active.Component key={`${current}-${mountKey}`} />
      </div>
      <nav
        className="proto-picker"
        aria-label="Prototype variants"
        data-ready={ready ? '' : undefined}
      >
        <span ref={highlightRef} className="proto-picker-highlight" aria-hidden="true" />
        {variants.map((variant, i) => (
          <button
            key={variant.name}
            ref={(el) => {
              itemRefs.current[i] = el
            }}
            type="button"
            className="proto-picker-item"
            data-active={i === current ? '' : undefined}
            aria-current={i === current ? 'true' : undefined}
            onClick={() => setActive(i)}
          >
            {variant.name}
          </button>
        ))}
        <span className="proto-picker-divider" aria-hidden="true" />
        <button
          type="button"
          className="proto-picker-item proto-picker-replay"
          aria-label="Replay animation (R)"
          onClick={() => setMountKey((k) => k + 1)}
        >
          ↻
        </button>
      </nav>
    </>
  )
}
