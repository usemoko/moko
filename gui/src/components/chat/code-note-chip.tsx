import { NOTE_NUMERALS, noteNumber } from '@moko/agent-contract/code-notes'
import { Badge } from '@moko/ui/components/badge'
import type { MarkdownInlineChips } from '@moko/ui/components/markdown'
import { useMemo } from 'react'

import type { ChatMessage } from '../../lib/chat'
import type { NoteRef } from '../code/use-code-workspace'

export interface CodeNoteRefHandlers {
  open: (ref: NoteRef) => void
  hover: (ref: NoteRef | undefined) => void
}

const NOTE_REF = new RegExp(`\\[[${NOTE_NUMERALS.join('')}]\\]`, 'u')

export type SentCode = Omit<NoteRef, 'number'>

export function sentCodeBeforeEach(messages: readonly ChatMessage[]): (SentCode | undefined)[] {
  const before: (SentCode | undefined)[] = []
  let sent: SentCode | undefined
  for (const message of messages) {
    before.push(sent)
    if (message.role !== 'user') continue
    const code = message.attachments?.find((attachment) => attachment.kind === 'code')
    if (code?.kind === 'code') sent = { version: code.version, codeVersionId: code.codeVersionId }
  }
  return before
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

export function useCodeNoteChips(
  sent: SentCode | undefined,
  handlers: CodeNoteRefHandlers | undefined,
): MarkdownInlineChips | undefined {
  const version = sent?.version
  const codeVersionId = sent?.codeVersionId
  return useMemo(() => {
    if (handlers === undefined || version === undefined || codeVersionId === undefined) {
      return undefined
    }
    return {
      pattern: NOTE_REF,
      render: (match: string) => {
        const numeral = match.slice(1, -1)
        const number = noteNumber(numeral) ?? 1
        return (
          <NoteChip
            numeral={numeral}
            target={{ version, codeVersionId, number }}
            handlers={handlers}
          />
        )
      },
    }
  }, [codeVersionId, handlers, version])
}
