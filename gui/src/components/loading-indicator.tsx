import { cn } from '@moko/ui/lib/utils'
import { motion, useReducedMotion } from 'motion/react'
import { useEffect, useState } from 'react'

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
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (still) return
    const id = window.setInterval(() => setTick((value) => value + 1), 1000 / fps)
    return () => window.clearInterval(id)
  }, [still])
  return (
    <span
      aria-hidden="true"
      className={cn('inline-block w-[4ch] shrink-0 font-mono text-primary', className)}
    >
      {waveFrame(tick)}
    </span>
  )
}

export function ShimmerText({ children, className }: { children: string; className?: string }) {
  const still = useReducedMotion() === true
  return (
    <motion.span
      className={cn(
        'bg-[linear-gradient(90deg,var(--muted-foreground)_35%,var(--foreground)_50%,var(--muted-foreground)_65%)] bg-size-[250%_100%] bg-clip-text text-transparent',
        className,
      )}
      initial={{ backgroundPositionX: '100%' }}
      animate={still ? { backgroundPositionX: '50%' } : { backgroundPositionX: '-150%' }}
      transition={still ? { duration: 0 } : { duration: 2.2, ease: 'linear', repeat: Infinity }}
    >
      {children}
    </motion.span>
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
