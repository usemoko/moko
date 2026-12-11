import { useEffect, useRef } from 'react'

const ramp = ' .·:-=+*#%@'
const cell = { w: 9, h: 15 }
const fps = 12

function hash(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return n - Math.floor(n)
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t)
}

function noise(x: number, y: number): number {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const u = smooth(x - xi)
  const v = smooth(y - yi)
  const a = hash(xi, yi)
  const b = hash(xi + 1, yi)
  const c = hash(xi, yi + 1)
  const d = hash(xi + 1, yi + 1)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}

function field(x: number, y: number, t: number): number {
  const n = noise(x * 0.06 + t, y * 0.1) * 0.65 + noise(x * 0.15 - t * 1.6, y * 0.25 + t) * 0.35
  return Math.max(0, (n - 0.42) / 0.58)
}

export function AsciiField() {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas || typeof ResizeObserver === 'undefined' || !window.matchMedia) return
    const ctx = canvas.getContext('2d')
    if (!canvas || !ctx) return
    const still = window.matchMedia('(prefers-reduced-motion: reduce)')
    let color = ''
    let frame = 0
    let last = 0

    const readColor = (): void => {
      color = getComputedStyle(canvas).getPropertyValue('--primary').trim() || 'currentColor'
    }

    const resize = (): void => {
      const dpr = window.devicePixelRatio || 1
      const { width, height } = canvas.getBoundingClientRect()
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }

    const draw = (time: number): void => {
      const { width, height } = canvas.getBoundingClientRect()
      const t = time / 9000
      ctx.clearRect(0, 0, width, height)
      ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace'
      ctx.textBaseline = 'top'
      ctx.fillStyle = color
      const cols = Math.ceil(width / cell.w)
      const rows = Math.ceil(height / cell.h)
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const v = field(x, y, t)
          if (v <= 0) continue
          const ch = ramp[Math.min(ramp.length - 1, Math.floor(v * ramp.length))]
          if (ch === ' ') continue
          ctx.globalAlpha = 0.12 + v * 0.38
          ctx.fillText(ch, x * cell.w, y * cell.h)
        }
      }
      ctx.globalAlpha = 1
    }

    const loop = (time: number): void => {
      frame = requestAnimationFrame(loop)
      if (time - last < 1000 / fps) return
      last = time
      draw(time)
    }

    const start = (): void => {
      cancelAnimationFrame(frame)
      resize()
      if (still.matches) draw(0)
      else frame = requestAnimationFrame(loop)
    }

    readColor()
    start()
    const resizeObserver = new ResizeObserver(start)
    resizeObserver.observe(canvas)
    const themeObserver = new MutationObserver(() => {
      readColor()
      if (still.matches) draw(0)
    })
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-palette'],
    })
    still.addEventListener('change', start)
    return () => {
      cancelAnimationFrame(frame)
      resizeObserver.disconnect()
      themeObserver.disconnect()
      still.removeEventListener('change', start)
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
