import { NOTE_NUMERALS, noteNumber } from '@moko/agent-contract/code-notes'
import { Badge } from '@moko/ui/components/badge'
import type { MarkdownProps } from '@moko/ui/components/markdown'

import type { ChatMessage } from '../../lib/chat'
import type { NoteRef } from '../code/use-code-workspace'

export interface CodeNoteRefHandlers {
  open: (ref: NoteRef) => void
  hover: (ref: NoteRef | undefined) => void
}

const NOTE_REF = new RegExp(`\\[[${NOTE_NUMERALS.join('')}]\\]`, 'u')

function sentCodeBefore(
  messages: readonly ChatMessage[],
  index: number,
): Omit<NoteRef, 'number'> | undefined {
  for (let at = index - 1; at >= 0; at -= 1) {
    const message = messages[at]
    if (message?.role !== 'user') continue
    const code = message.attachments?.find((attachment) => attachment.kind === 'code')
    if (code?.kind === 'code') return { version: code.version, codeVersionId: code.codeVersionId }
  }
  return undefined
}

function NoteChip({
  numeral,
  target,
  handlers,
}: {
  numeral: string
  target: NoteRef
  handlers: CodeNoteRefHandlers
}) {
  return (
    <Badge
      variant="outline"
      className="mx-0.5 h-5 px-1.5 align-text-bottom text-meta"
      render={<button type="button" />}
      aria-label={`Open note ${numeral} on v${target.version}`}
      onClick={() => handlers.open(target)}
      onMouseEnter={() => handlers.hover(target)}
      onMouseLeave={() => handlers.hover(undefined)}
      onFocus={() => handlers.hover(target)}
      onBlur={() => handlers.hover(undefined)}
    >
      {numeral}
    </Badge>
  )
}

export function codeNoteChipProps(
  messages: readonly ChatMessage[],
  index: number,
  handlers: CodeNoteRefHandlers | undefined,
): Pick<MarkdownProps, 'inlineChips'> {
  const sent = handlers === undefined ? undefined : sentCodeBefore(messages, index)
  if (handlers === undefined || sent === undefined) return {}
  return {
    inlineChips: {
      pattern: NOTE_REF,
      render: (match) => {
        const numeral = match.slice(1, -1)
        const number = noteNumber(numeral) ?? 1
        return <NoteChip numeral={numeral} target={{ ...sent, number }} handlers={handlers} />
      },
    },
  }
}
