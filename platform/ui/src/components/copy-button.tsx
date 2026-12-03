'use client'

import { Button } from '@moko/ui/components/button'
import { CheckIcon, CopyIcon } from 'lucide-react'
import * as React from 'react'

function CopyButton({
  value,
  label = 'Copy',
  copiedLabel = 'Copied',
  onClick,
  ...props
}: React.ComponentProps<typeof Button> & { value: string; label?: string; copiedLabel?: string }) {
  const [copied, setCopied] = React.useState(false)

  React.useEffect(() => {
    if (!copied) return
    const timeout = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timeout)
  }, [copied])

  return (
    <>
      <Button
        data-copied={copied || undefined}
        aria-label={copied ? copiedLabel : label}
        {...props}
        onClick={(event) => {
          onClick?.(event)
          void navigator.clipboard
            ?.writeText(value)
            .then(() => setCopied(true))
            .catch(() => {})
        }}
      >
        {copied ? <CheckIcon /> : <CopyIcon />}
      </Button>
      <span aria-live="polite" className="sr-only">
        {copied ? 'Copied' : ''}
      </span>
    </>
  )
}

export { CopyButton }
