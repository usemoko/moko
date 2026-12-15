import { useEffect, useRef } from 'react'

import { cell, noiseField } from './ascii-noise'
import { glyphRenderer } from './ascii-renderer'

const fps = 12

export function AsciiField() {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas || typeof ResizeObserver === 'undefined' || !window.matchMedia) return
    const renderer = glyphRenderer(canvas)
    if (!renderer) return
    const still = window.matchMedia('(prefers-reduced-motion: reduce)')
    const field = noiseField()
    let width = 0
    let height = 0
    let timer = 0
    let frame = 0

    const readColor = (): void => {
      const style = getComputedStyle(canvas)
      renderer.setColor(style.getPropertyValue('--primary').trim() || style.color)
    }

    const draw = (time: number): void => {
      renderer.draw(field(Math.ceil(width / cell.w), Math.ceil(height / cell.h), time))
    }

    const tick = (time: number): void => {
      draw(time)
      timer = window.setTimeout(
        () => {
          frame = requestAnimationFrame(tick)
        },
        Math.max(0, 1000 / fps - (performance.now() - time)),
      )
    }

    const stop = (): void => {
      window.clearTimeout(timer)
      cancelAnimationFrame(frame)
    }

    const frozen = (): boolean => still.matches || !renderer.animated

    const start = (): void => {
      stop()
      if (frozen()) draw(0)
      else tick(performance.now())
    }

    readColor()
    const resizeObserver = new ResizeObserver(([entry]) => {
      width = entry.contentRect.width
      height = entry.contentRect.height
      renderer.resize(width, height, window.devicePixelRatio || 1)
      start()
    })
    resizeObserver.observe(canvas)
    const themeObserver = new MutationObserver(() => {
      readColor()
      if (frozen()) draw(0)
    })
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-palette'],
    })
    still.addEventListener('change', start)
    return () => {
      stop()
      resizeObserver.disconnect()
      themeObserver.disconnect()
      still.removeEventListener('change', start)
      renderer.dispose()
    }
  }, [])

  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 -z-10 size-full [mask-image:linear-gradient(to_bottom,transparent_10%,black_85%)]"
    />
  )
}
