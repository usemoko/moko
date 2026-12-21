import { COMPLETION_BLANK, readSkeletonFills } from '@moko/agent-contract/practice-format'
import type { PracticeFormat, ProblemFormatKind } from '@moko/agent-contract/practice-format'
import { FORMAT_LABELS, requiredFormat } from '@moko/learning/practice-format'
import type { FormatPlan } from '@moko/learning/practice-format'

const MAX_PARSONS_LINES = 40
const MAX_BLANKS = 6
const MAX_OPTIONS = 5
const MAX_OPTION_CHARS = 240

const FORMAT_PROPERTY = {
  format: {
    type: 'object',
    description:
      'Problem format payload. Use the format the system prompt requires for the chosen tags.',
    properties: {
      kind: {
        type: 'string',
        enum: ['worked_example', 'parsons', 'completion', 'blank', 'choice'],
      },
      example: {
        type: 'object',
        properties: { statement: { type: 'string' }, solution: { type: 'string' } },
        required: ['statement', 'solution'],
      },
      lines: { type: 'array', items: { type: 'string' } },
      skeleton: { type: 'string' },
      options: { type: 'array', items: { type: 'string' } },
    },
    required: ['kind'],
  },
} as const

type FormatCheck = { ok: true; format: PracticeFormat | undefined } | { ok: false; error: string }

function field(entry: object, key: string): unknown {
  return (entry as Record<string, unknown>)[key]
}

function normalize(text: string): string {
  return text.replace(/\r\n?/g, '\n').trim()
}

function shuffled(lines: readonly string[], random: () => number): string[] {
  const order = [...lines]
  for (let attempt = 0; attempt < 8; attempt += 1) {
    for (let index = order.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(random() * (index + 1))
      ;[order[index], order[swap]] = [order[swap]!, order[index]!]
    }
    if (order.some((line, index) => line !== lines[index])) return order
  }
  return [...lines.slice(1), lines[0]!]
}

function readWorkedExample(raw: object, solution: string): PracticeFormat | undefined {
  const example = field(raw, 'example')
  if (example === null || typeof example !== 'object') return undefined
  const statement = field(example, 'statement')
  const worked = field(example, 'solution')
  if (typeof statement !== 'string' || typeof worked !== 'string') return undefined
  if (statement.trim() === '' || worked.trim() === '') return undefined
  if (normalize(worked).includes(normalize(solution))) return undefined
  return {
    kind: 'worked_example',
    example: { statement: statement.trim(), solution: worked.trim() },
  }
}

function readParsons(
  raw: object,
  solution: string,
  random: () => number,
): PracticeFormat | undefined {
  const lines = field(raw, 'lines')
  if (!Array.isArray(lines) || lines.length < 2 || lines.length > MAX_PARSONS_LINES) {
    return undefined
  }
  if (!lines.every((line): line is string => typeof line === 'string' && line.trim() !== '')) {
    return undefined
  }
  const cleaned = lines.map((line) => line.replace(/\s+$/u, ''))
  if (normalize(cleaned.join('\n')) !== normalize(solution)) return undefined
  if (new Set(cleaned).size < 2) return undefined
  return { kind: 'parsons', lines: shuffled(cleaned, random) }
}

function readCompletion(raw: object, solution: string): PracticeFormat | undefined {
  const skeleton = field(raw, 'skeleton')
  if (typeof skeleton !== 'string') return undefined
  const trimmed = normalize(skeleton)
  const blanks = trimmed.split(COMPLETION_BLANK).length - 1
  if (blanks < 1 || blanks > MAX_BLANKS) return undefined
  const fills = readSkeletonFills(trimmed, normalize(solution))
  if (fills === undefined || fills.every((fill) => fill.trim() === '')) return undefined
  return { kind: 'completion', skeleton: trimmed }
}

function readChoice(
  raw: object,
  solution: string,
  random: () => number,
): PracticeFormat | undefined {
  const options = field(raw, 'options')
  if (!Array.isArray(options) || options.length < 2 || options.length > MAX_OPTIONS) {
    return undefined
  }
  if (!options.every((option): option is string => typeof option === 'string')) {
    return undefined
  }
  const cleaned = options.map((option) => option.replace(/\s+/gu, ' ').trim())
  if (cleaned.some((option) => option === '' || option.length > MAX_OPTION_CHARS)) {
    return undefined
  }
  if (new Set(cleaned.map((option) => option.toLowerCase())).size !== cleaned.length) {
    return undefined
  }
  const flat = solution.replace(/\s+/gu, ' ')
  if (!cleaned.some((option) => flat.includes(option))) {
    return undefined
  }
  return { kind: 'choice', options: shuffled(cleaned, random) }
}

function readPayload(
  kind: ProblemFormatKind,
  raw: object,
  solution: string,
  random: () => number,
): PracticeFormat | undefined {
  switch (kind) {
    case 'worked_example':
      return readWorkedExample(raw, solution)
    case 'parsons':
      return readParsons(raw, solution, random)
    case 'completion':
      return readCompletion(raw, solution)
    case 'blank':
      return { kind: 'blank' }
    case 'choice':
      return readChoice(raw, solution, random)
  }
}

function checkProposedFormat(
  plan: FormatPlan | undefined,
  tags: readonly string[],
  raw: unknown,
  solution: string,
  random: () => number = Math.random,
): FormatCheck {
  const required = plan === undefined ? 'blank' : requiredFormat(plan, tags)
  const wrong = { ok: false, error: `The problem format must be a ${FORMAT_LABELS[required]}.` }
  if (raw === undefined || raw === null) {
    return required === 'blank' ? { ok: true, format: undefined } : (wrong as FormatCheck)
  }
  if (typeof raw !== 'object' || field(raw, 'kind') !== required) return wrong as FormatCheck
  const format = readPayload(required, raw, solution, random)
  if (format === undefined) {
    return { ok: false, error: `Invalid ${FORMAT_LABELS[required]} payload.` }
  }
  return { ok: true, format: format.kind === 'blank' ? undefined : format }
}

export { checkProposedFormat, FORMAT_PROPERTY }
