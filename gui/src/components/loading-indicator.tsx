import { cn } from '@moko/ui/lib/utils'
import { useReducedMotion } from 'motion/react'
import { useEffect, useRef } from 'react'

const ramp = '.·:-=+*#'
const cells = 4
const fps = 12

function waveFrame(tick: number): string {
  let frame = ''
  for (let i = 0; i < cells; i++) {
    const v = (Math.sin(tick * 0.55 - i * 0.9) + 1) / 2
    frame += ramp[Math.min(ramp.length - 1, Math.floor(v * ramp.length))]
  }
  return frame
}

export function LoadingWave({ className }: { className?: string }) {
  const still = useReducedMotion() === true
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const text = ref.current?.firstChild
    if (still || !text) return
    let tick = 0
    const id = window.setInterval(() => {
      tick += 1
      text.nodeValue = waveFrame(tick)
    }, 1000 / fps)
    return () => {
      window.clearInterval(id)
      text.nodeValue = waveFrame(0)
    }
  }, [still])
  return (
    <span
      ref={ref}
      aria-hidden="true"
      className={cn('inline-block w-[4ch] shrink-0 font-mono text-primary', className)}
    >
      {waveFrame(0)}
    </span>
  )
}

const sweep = { duration: 2200, iterations: Infinity, easing: 'linear' }
const bandMotion = {
  from: 'translateX(-18.75%)',
  to: 'translateX(28.125%)',
  still: 'translateX(-9.375%)',
}
const labelMotion = { from: 'translateX(150%)', to: 'translateX(-225%)', still: 'translateX(75%)' }

export function ShimmerText({ children, className }: { children: string; className?: string }) {
  const still = useReducedMotion() === true
  const bandRef = useRef<HTMLSpanElement>(null)
  const labelRef = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const bandNode = bandRef.current
    const labelNode = labelRef.current
    if (still || !bandNode || !labelNode || typeof bandNode.animate !== 'function') return
    const animations = [
      bandNode.animate([{ transform: bandMotion.from }, { transform: bandMotion.to }], sweep),
      labelNode.animate([{ transform: labelMotion.from }, { transform: labelMotion.to }], sweep),
    ]
    const start = document.timeline.currentTime
    for (const animation of animations) animation.startTime = start
    return () => {
      for (const animation of animations) animation.cancel()
    }
  }, [still])
  return (
    <span className={cn('relative text-muted-foreground', className)}>
      {children}
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <span
          ref={bandRef}
          style={{ transform: still ? bandMotion.still : bandMotion.from }}
          className="absolute inset-y-0 left-[-500%] w-[800%] [mask-image:linear-gradient(90deg,transparent_35%,black_50%,transparent_65%)] [mask-repeat:repeat-x] [mask-size:31.25%_100%]"
        >
          <span
            ref={labelRef}
            data-label={children}
            style={{ transform: still ? labelMotion.still : labelMotion.from }}
            className="absolute inset-y-0 left-[62.5%] w-[12.5%] truncate text-foreground before:content-[attr(data-label)]"
          />
        </span>
      </span>
    </span>
  )
}

export function LoadingIndicator({ label, className }: { label: string; className?: string }) {
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-2', className)}>
      <LoadingWave />
      <ShimmerText className="truncate">{label}</ShimmerText>
    </span>
  )
}
