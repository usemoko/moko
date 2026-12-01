import { useEffect, useRef, useState } from 'react'

import './project-variant-picker.css'

const variants = ['project-home', 'sidebar', 'chat-header', 'desktop-folders'] as const
type ProjectVariant = (typeof variants)[number]

const labels = {
  'project-home': 'Project home',
  sidebar: 'Sidebar',
  'chat-header': 'Chat header',
  'desktop-folders': 'Desktop folders',
}

function projectVariant(value: unknown): ProjectVariant | undefined {
  return variants.find((variant) => variant === value)
}

function ProjectVariantPicker({
  active,
  onChange,
}: {
  active: ProjectVariant
  onChange: (variant: ProjectVariant) => void
}) {
  const [hidden, setHidden] = useState(false)
  const list = useRef<HTMLElement>(null)
  const activeButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const panel = list.current
    const button = activeButton.current
    if (!panel || !button || panel.clientHeight === 0) return
    const a = panel.getBoundingClientRect()
    const b = button.getBoundingClientRect()
    if (b.top < a.top) panel.scrollTop -= a.top - b.top + 6
    if (b.bottom > a.bottom) panel.scrollTop += b.bottom - a.bottom + 6
  }, [active, hidden])

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey
      )
        return
      if (
        event.target instanceof HTMLElement &&
        event.target.closest(
          'input, textarea, select, [contenteditable], [role="dialog"], [role="menu"]',
        )
      )
        return
      const direction =
        event.key === 'ArrowUp' || event.key === 'ArrowLeft'
          ? -1
          : event.key === 'ArrowDown' || event.key === 'ArrowRight'
            ? 1
            : 0
      if (event.key.toLowerCase() === 'h') {
        if (
          !hidden &&
          event.target instanceof HTMLElement &&
          event.target.closest('.variant-picker')
        ) {
          document
            .querySelector<HTMLElement>('.project-stage main h1')
            ?.focus({ preventScroll: true })
        }
        setHidden(!hidden)
      }
      if (!direction) return
      const next =
        variants[(variants.indexOf(active) + direction + variants.length) % variants.length]
      event.preventDefault()
      onChange(next)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, hidden, onChange])

  return (
    <>
      <nav className="variant-picker" aria-label="Variants" ref={list} hidden={hidden}>
        <div className="variant-picker-group" role="group" aria-labelledby="project-variant-axis">
          <span id="project-variant-axis">↳ Structure</span>
          {variants.map((variant) => (
            <button
              key={variant}
              ref={active === variant ? activeButton : undefined}
              type="button"
              aria-pressed={active === variant}
              onClick={() => onChange(variant)}
            >
              {labels[variant]}
            </button>
          ))}
        </div>
      </nav>
      <div className="variant-picker-select" hidden={hidden}>
        <select
          aria-label="Variant"
          value={active}
          onChange={(event) => {
            const next = projectVariant(event.target.value)
            if (next) onChange(next)
          }}
        >
          <optgroup label="Structure">
            {variants.map((variant) => (
              <option value={variant} key={variant}>
                {labels[variant]}
              </option>
            ))}
          </optgroup>
        </select>
      </div>
    </>
  )
}

export { ProjectVariantPicker, projectVariant }
export type { ProjectVariant }
