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

function AsciiWave({ still }: { still: boolean }) {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (still) return
    const id = window.setInterval(() => setTick((value) => value + 1), 1000 / fps)
    return () => window.clearInterval(id)
  }, [still])
  return (
    <span aria-hidden="true" className="inline-block w-[4ch] font-mono text-primary">
      {waveFrame(tick)}
    </span>
  )
}

export function ThinkingIndicator() {
  const still = useReducedMotion() === true
  return (
    <span className="inline-flex items-center gap-2">
      <AsciiWave still={still} />
      <motion.span
        className="bg-[linear-gradient(90deg,var(--muted-foreground)_35%,var(--foreground)_50%,var(--muted-foreground)_65%)] bg-size-[250%_100%] bg-clip-text text-transparent"
        initial={{ backgroundPositionX: '100%' }}
        animate={still ? { backgroundPositionX: '50%' } : { backgroundPositionX: '-150%' }}
        transition={still ? { duration: 0 } : { duration: 2.2, ease: 'linear', repeat: Infinity }}
      >
        Thinking…
      </motion.span>
    </span>
  )
}
