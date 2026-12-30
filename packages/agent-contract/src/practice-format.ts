import { type } from 'arktype'

import { lazy } from './lazy.js'

const PROBLEM_FORMATS = ['worked_example', 'parsons', 'completion', 'blank', 'choice'] as const

type ProblemFormatKind = (typeof PROBLEM_FORMATS)[number]

const COMPLETION_BLANK = '___'
const CHOICE_PREFIX = 'Answer: '
const GUESSED_TEXT = 'I guessed.'

interface ChoiceResponse {
  picked: string
  reasoning: string
}

const PracticeFormatSchema = lazy(() =>
  type({
    '+': 'reject',
    kind: "'worked_example'",
    example: { '+': 'reject', statement: 'string > 0', solution: 'string > 0' },
  })
    .or({ '+': 'reject', kind: "'parsons'", lines: 'string[] > 1' })
    .or({ '+': 'reject', kind: "'completion'", skeleton: 'string > 0' })
    .or({ '+': 'reject', kind: "'blank'" })
    .or({ '+': 'reject', kind: "'choice'", options: 'string[] > 1' }),
)
type PracticeFormat = typeof PracticeFormatSchema.infer

function skeletonParts(skeleton: string): string[] {
  return skeleton.split(COMPLETION_BLANK)
}

function fillSkeleton(skeleton: string, fills: readonly string[]): string {
  const parts = skeletonParts(skeleton)
  return parts
    .map((part, index) => (index === 0 ? part : `${fills[index - 1] ?? ''}${part}`))
    .join('')
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function readSkeletonFills(skeleton: string, text: string): string[] | undefined {
  const parts = skeletonParts(skeleton)
  const pattern = new RegExp(`^${parts.map(escapeRegExp).join('([^\\n]*?)')}$`, 'u')
  const match = pattern.exec(text)
  return match === null ? undefined : match.slice(1)
}

function writeChoiceResponse(response: ChoiceResponse): string {
  return response.reasoning === ''
    ? `${CHOICE_PREFIX}${response.picked}`
    : `${CHOICE_PREFIX}${response.picked}\n\n${response.reasoning}`
}

function readChoiceResponse(options: readonly string[], text: string): ChoiceResponse {
  if (!text.startsWith(CHOICE_PREFIX)) {
    return { picked: '', reasoning: text }
  }
  const body = text.slice(CHOICE_PREFIX.length)
  const picked = options.find((option) => body === option || body.startsWith(`${option}\n\n`))
  if (picked === undefined) {
    return { picked: '', reasoning: text }
  }
  return { picked, reasoning: body.slice(picked.length + 2) }
}

export {
  CHOICE_PREFIX,
  COMPLETION_BLANK,
  GUESSED_TEXT,
  readChoiceResponse,
  writeChoiceResponse,
  fillSkeleton,
  PracticeFormatSchema,
  PROBLEM_FORMATS,
  readSkeletonFills,
  skeletonParts,
}
export type { ChoiceResponse, PracticeFormat, ProblemFormatKind }
