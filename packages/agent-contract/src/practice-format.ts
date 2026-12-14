import { type } from 'arktype'

import { lazy } from './lazy.js'

const PROBLEM_FORMATS = ['worked_example', 'parsons', 'completion', 'blank'] as const

type ProblemFormatKind = (typeof PROBLEM_FORMATS)[number]

const COMPLETION_BLANK = '___'

const PracticeFormatSchema = lazy(() =>
  type({
    '+': 'reject',
    kind: "'worked_example'",
    example: { '+': 'reject', statement: 'string > 0', solution: 'string > 0' },
  })
    .or({ '+': 'reject', kind: "'parsons'", lines: 'string[] > 1' })
    .or({ '+': 'reject', kind: "'completion'", skeleton: 'string > 0' })
    .or({ '+': 'reject', kind: "'blank'" }),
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

export {
  COMPLETION_BLANK,
  fillSkeleton,
  PracticeFormatSchema,
  PROBLEM_FORMATS,
  readSkeletonFills,
  skeletonParts,
}
export type { PracticeFormat, ProblemFormatKind }
