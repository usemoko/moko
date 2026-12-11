'use client'

import { Button } from '@moko/ui/components/button'
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from '@moko/ui/components/code-block'
import { useHighlightedCode } from '@moko/ui/hooks/use-highlighted-code'
import { WrapText } from 'lucide-react'
import * as React from 'react'

import { CopyButton } from './copy-button'

function CodeBlockWrapButton({
  pressed,
  onPressedChange,
}: {
  pressed: boolean
  onPressedChange: (pressed: boolean) => void
}) {
  return (
    <Button
      aria-label={pressed ? 'Disable code wrapping' : 'Enable code wrapping'}
      aria-pressed={pressed}
      onClick={() => onPressedChange(!pressed)}
      size="icon-xs"
      variant="ghost"
    >
      <WrapText aria-hidden="true" />
    </Button>
  )
}

function MarkdownCodeBlock({ code, language }: { code: string; language?: string }) {
  const [wrap, setWrap] = React.useState(false)
  const label = language || 'Text'
  const lines = useHighlightedCode(code, language ?? '')

  return (
    <CodeBlock className="not-prose my-4">
      <CodeBlockHeader>
        <CodeBlockTitle>{label}</CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockWrapButton pressed={wrap} onPressedChange={setWrap} />
          <CopyButton value={code} size="icon-xs" variant="ghost" />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent wrap={wrap}>
        {lines.map((line, index) => (
          <CodeBlockLine key={index}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  )
}

export { MarkdownCodeBlock }
