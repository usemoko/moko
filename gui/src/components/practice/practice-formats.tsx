import {
  fillSkeleton,
  readChoiceResponse,
  readSkeletonFills,
  skeletonParts,
  writeChoiceResponse,
} from '@moko/agent-contract/practice-format'
import type { PracticeFormat } from '@moko/agent-contract/practice-format'
import { Button } from '@moko/ui/components/button'
import { CodeBlock, CodeBlockContent } from '@moko/ui/components/code-block'
import { Field, FieldContent, FieldLabel } from '@moko/ui/components/field'
import { Input } from '@moko/ui/components/input'
import { Item, ItemActions, ItemContent } from '@moko/ui/components/item'
import { RadioGroup, RadioGroupItem } from '@moko/ui/components/radio-group'
import { SectionHeader } from '@moko/ui/components/section-header'
import { Textarea } from '@moko/ui/components/textarea'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'

type ParsonsFormat = Extract<PracticeFormat, { kind: 'parsons' }>
type CompletionFormat = Extract<PracticeFormat, { kind: 'completion' }>
type WorkedFormat = Extract<PracticeFormat, { kind: 'worked_example' }>
type ChoiceFormat = Extract<PracticeFormat, { kind: 'choice' }>

function initialDraft(format: PracticeFormat | undefined, draft: string): string {
  if (draft !== '' || format === undefined) return draft
  if (format.kind === 'parsons') return format.lines.join('\n')
  if (format.kind === 'completion') return format.skeleton
  return draft
}

function sameLines(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false
  const left = [...a].sort()
  const right = [...b].sort()
  return left.every((line, index) => line === right[index])
}

function parsonsOrder(lines: readonly string[], value: string): string[] {
  const candidate = value.split('\n')
  return sameLines(candidate, lines) ? candidate : [...lines]
}

function WorkedExample({ format }: { format: WorkedFormat }) {
  return (
    <section aria-label="Worked example" className="mt-6 flex min-w-0 flex-col gap-2">
      <SectionHeader as="h3" title="Worked example" />
      <p className="whitespace-pre-wrap">{format.example.statement}</p>
      <CodeBlock size="sm">
        <CodeBlockContent wrap>{format.example.solution}</CodeBlockContent>
      </CodeBlock>
    </section>
  )
}

interface EditorProps {
  value: string
  disabled: boolean
  onChange: (value: string) => void
}

function ParsonsEditor({
  format,
  value,
  disabled,
  onChange,
}: EditorProps & { format: ParsonsFormat }) {
  const order = parsonsOrder(format.lines, value)
  const rows = useRef<(HTMLButtonElement | null)[]>([])
  const [focusIndex, setFocusIndex] = useState<number | undefined>(undefined)
  const [announcement, setAnnouncement] = useState('')
  const hintId = useId()

  useEffect(() => {
    if (focusIndex !== undefined) rows.current[focusIndex]?.focus()
  }, [focusIndex, value])

  const move = (from: number, to: number): void => {
    if (disabled || to < 0 || to >= order.length) return
    const next = [...order]
    const [line] = next.splice(from, 1)
    next.splice(to, 0, line!)
    onChange(next.join('\n'))
    setFocusIndex(to)
    setAnnouncement(`Line moved to position ${to + 1} of ${order.length}.`)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      const target = event.key === 'ArrowUp' ? index - 1 : index + 1
      if (event.altKey) move(index, target)
      else rows.current[target]?.focus()
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <p id={hintId} className="text-meta text-muted-foreground">
        Put the lines in order. Press Alt with the up or down arrow to move the focused line.
      </p>
      <ol className="flex min-w-0 flex-col gap-1" aria-describedby={hintId}>
        {order.map((line, index) => (
          <li key={`${line}-${index}`}>
            <Item variant="outline" size="sm">
              <ItemContent>
                <Button
                  type="button"
                  variant="ghost"
                  ref={(node) => {
                    rows.current[index] = node
                  }}
                  aria-label={`Line ${index + 1} of ${order.length}: ${line.trim()}`}
                  aria-describedby={hintId}
                  className="h-auto min-w-0 justify-start font-mono whitespace-pre"
                  onKeyDown={(event) => handleKeyDown(event, index)}
                >
                  {line}
                </Button>
              </ItemContent>
              <ItemActions>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Move line ${index + 1} up`}
                  disabled={disabled || index === 0}
                  onClick={() => move(index, index - 1)}
                >
                  <ArrowUp size={16} strokeWidth={1.5} aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Move line ${index + 1} down`}
                  disabled={disabled || index === order.length - 1}
                  onClick={() => move(index, index + 1)}
                >
                  <ArrowDown size={16} strokeWidth={1.5} aria-hidden="true" />
                </Button>
              </ItemActions>
            </Item>
          </li>
        ))}
      </ol>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  )
}

function CompletionEditor({
  format,
  value,
  disabled,
  onChange,
}: EditorProps & { format: CompletionFormat }) {
  const parts = skeletonParts(format.skeleton)
  const [fills, setFills] = useState<string[]>(
    () => readSkeletonFills(format.skeleton, value) ?? parts.slice(1).map(() => ''),
  )
  const update = (index: number, text: string): void => {
    const next = fills.map((fill, position) => (position === index ? text : fill))
    setFills(next)
    onChange(fillSkeleton(format.skeleton, next))
  }
  return (
    <CodeBlock>
      <CodeBlockContent wrap>
        {parts.map((part, index) => (
          <span key={index}>
            {index > 0 ? (
              <Input
                aria-label={`Blank ${index} of ${parts.length - 1}`}
                className="inline-flex h-7 w-40 align-baseline font-mono"
                spellCheck={false}
                readOnly={disabled}
                value={fills[index - 1] === '___' ? '' : (fills[index - 1] ?? '')}
                onChange={(event) => update(index - 1, event.target.value)}
              />
            ) : undefined}
            {part}
          </span>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  )
}

function ChoiceEditor({
  format,
  value,
  disabled,
  onChange,
}: EditorProps & { format: ChoiceFormat }) {
  const { picked, reasoning } = readChoiceResponse(format.options, value)
  const baseId = useId()
  const reasonId = `${baseId}-reason`
  const update = (next: { picked: string; reasoning: string }): void => {
    onChange(next.picked === '' ? next.reasoning : writeChoiceResponse(next))
  }
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <RadioGroup
        aria-label="Options"
        value={picked}
        disabled={disabled}
        onValueChange={(next) => update({ picked: String(next), reasoning })}
      >
        {format.options.map((option, index) => (
          <FieldLabel key={option} htmlFor={`${baseId}-${index}`}>
            <Field orientation="horizontal">
              <RadioGroupItem value={option} id={`${baseId}-${index}`} />
              <FieldContent>
                <span className="whitespace-pre-wrap">{option}</span>
              </FieldContent>
            </Field>
          </FieldLabel>
        ))}
      </RadioGroup>
      <div className="flex min-w-0 flex-col gap-2">
        <label htmlFor={reasonId}>Why this one?</label>
        <Textarea
          id={reasonId}
          className="min-h-28"
          value={reasoning}
          readOnly={disabled}
          placeholder="What made you pick it, or rule the others out. Rough is fine."
          onChange={(event) => update({ picked, reasoning: event.target.value })}
        />
      </div>
    </div>
  )
}

function formatEditor(format: PracticeFormat | undefined, props: EditorProps) {
  if (format?.kind === 'choice') return <ChoiceEditor format={format} {...props} />
  if (format?.kind === 'parsons') return <ParsonsEditor format={format} {...props} />
  if (format?.kind === 'completion')
    return <CompletionEditor key={format.skeleton} format={format} {...props} />
  return undefined
}

const FORMAT_PROMPTS = {
  parsons: 'Arrange the lines',
  completion: 'Fill the blanks',
  choice: 'Pick one, then say why',
} as const

export { FORMAT_PROMPTS, formatEditor, initialDraft, WorkedExample }
