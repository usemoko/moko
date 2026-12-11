import type { AgentTool } from '@earendil-works/pi-agent-core'
import type {
  ChatCodeNotesPayload,
  CodeNote,
  CodeVersion,
  MessageAttachment,
  PracticeProblem,
} from '@moko/agent-contract'
import { CODE_NOTE_KINDS, MAX_CODE_NOTES, noteNumeral } from '@moko/agent-contract/code-notes'
import type { CodeAttachment, CodeNoteDraft, LearningStore } from '@moko/learning'
import { DIAL_SENTENCES } from '@moko/learning/policy-renderer'
import type { DialLevel } from '@moko/learning/policy-renderer'
import { hasUnfinishedPractice } from '@moko/learning/teaching'

import { changedRange, codeLines } from './code-diff.js'
import { createRefusals, toolResult } from './tool-refusals.js'

const ANNOTATE_CODE = 'annotate_code'
const MAX_NUDGE = 140
const MAX_WHY = 400
const MAX_INLINE_CODE = 40
const NOTES_OFF = 'Code notes are off while a practice problem is open; offer a hint instead.'

interface CodeNotesState {
  drafts: CodeNoteDraft[] | undefined
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? { ...value }
    : undefined
}

function smugglesCode(text: string): boolean {
  if (/```|~~~/u.test(text)) return true
  return [...text.matchAll(/`([^`]*)`/gu)].some((match) => match[1]!.length > MAX_INLINE_CODE)
}

function isHttps(url: string): boolean {
  try {
    return new URL(url).protocol === 'https:'
  } catch {
    return false
  }
}

function optionalText(value: unknown): string | undefined | false {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

function parseNote(raw: unknown, index: number, code: readonly string[]): CodeNoteDraft | string {
  const label = `Note ${index + 1}`
  const note = record(raw)
  if (note === undefined) return `${label} must be an object.`
  const kind = note.kind
  if (typeof kind !== 'string' || !(CODE_NOTE_KINDS as readonly string[]).includes(kind)) {
    return `${label}: kind must be mistake, improve, question or good.`
  }
  const fromLine = note.fromLine
  const toLine = note.toLine ?? fromLine
  const inRange = (line: unknown): line is number =>
    Number.isInteger(line) && (line as number) >= 1 && (line as number) <= code.length
  if (!inRange(fromLine) || !inRange(toLine) || toLine < fromLine) {
    return `${label}: fromLine and toLine must be lines 1-${code.length} of this version, with toLine not before fromLine.`
  }
  const anchorText = typeof note.anchorText === 'string' ? note.anchorText : ''
  if (anchorText.trim() !== code[fromLine - 1]!.trim()) {
    return `${label}: anchorText must be the text of line ${fromLine}, which reads: ${code[fromLine - 1]!.trim()}`
  }
  const nudge = optionalText(note.nudge)
  if (nudge === undefined || nudge === false || nudge.length > MAX_NUDGE) {
    return `${label}: nudge must be one line of at most ${MAX_NUDGE} characters.`
  }
  const why = optionalText(note.why)
  if (why === false || (why !== undefined && why.length > MAX_WHY)) {
    return `${label}: why must be at most ${MAX_WHY} characters.`
  }
  if (smugglesCode(nudge) || (why !== undefined && smugglesCode(why))) {
    return `${label}: never put corrected code in a note. No code blocks, and inline code of at most ${MAX_INLINE_CODE} characters.`
  }
  let ref: CodeNote['ref']
  if (note.ref !== undefined && note.ref !== null) {
    const raw = record(note.ref)
    const refLabel = optionalText(raw?.label)
    const url = optionalText(raw?.url)
    if (typeof refLabel !== 'string' || typeof url !== 'string' || !isHttps(url)) {
      return `${label}: ref needs a label and an https url.`
    }
    ref = { label: refLabel, url }
  }
  return {
    kind: kind as CodeNote['kind'],
    fromLine,
    toLine,
    anchorText: code[fromLine - 1]!,
    nudge,
    ...(why !== undefined ? { why } : {}),
    ...(ref !== undefined ? { ref } : {}),
  }
}

function validate(params: unknown, current: CodeAttachment): CodeNoteDraft[] | string {
  const args = record(params)
  if (args?.codeVersionId !== current.codeVersionId) {
    return `Annotate only the learner's latest Code version: codeVersionId "${current.codeVersionId}".`
  }
  const notes = args.notes
  if (!Array.isArray(notes) || notes.length === 0 || notes.length > MAX_CODE_NOTES) {
    return `Give 1-${MAX_CODE_NOTES} notes, most important first.`
  }
  const code = codeLines(current.text)
  const drafts: CodeNoteDraft[] = []
  for (const [index, raw] of notes.entries()) {
    const parsed = parseNote(raw, index, code)
    if (typeof parsed === 'string') return parsed
    drafts.push(parsed)
  }
  if (drafts.filter((draft) => draft.kind === 'good').length > 1) {
    return 'Give at most one good note.'
  }
  return drafts
}

function annotateTool(state: CodeNotesState, current: CodeAttachment): AgentTool {
  const refusals = createRefusals('Answer the learner in prose without notes.')
  return {
    name: ANNOTATE_CODE,
    label: "Pin notes to the learner's code",
    description: `Pin 1-${MAX_CODE_NOTES} short notes to line ranges of the Code version the learner just sent, most important first. Each note points and nudges; it never contains corrected code.`,
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        codeVersionId: { type: 'string' },
        notes: {
          type: 'array',
          description: `1-${MAX_CODE_NOTES} notes, most important first.`,
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              kind: { type: 'string', enum: [...CODE_NOTE_KINDS] },
              fromLine: { type: 'integer', minimum: 1 },
              toLine: { type: 'integer', minimum: 1 },
              anchorText: { type: 'string', description: 'The exact text of fromLine.' },
              nudge: { type: 'string', description: `At most ${MAX_NUDGE} characters.` },
              why: { type: 'string', description: `At most ${MAX_WHY} characters.` },
              ref: {
                type: 'object',
                additionalProperties: false,
                properties: { label: { type: 'string' }, url: { type: 'string' } },
                required: ['label', 'url'],
              },
            },
            required: ['kind', 'fromLine', 'anchorText', 'nudge'],
          },
        },
      },
      required: ['codeVersionId', 'notes'],
    },
    execute: async (_id, params) => {
      if (state.drafts !== undefined) {
        return toolResult('Notes were already pinned this turn.', true)
      }
      const exhausted = refusals.exhausted()
      if (exhausted !== undefined) return exhausted
      const drafts = validate(params, current)
      if (typeof drafts === 'string') return refusals.refuse(drafts)
      state.drafts = drafts
      const refs = drafts.map((_draft, index) => `[${noteNumeral(index + 1)}]`).join(' ')
      return toolResult(
        `Annotated ${drafts.length} notes on v${current.version}. Now answer the learner, referring to the notes as ${refs}.`,
      )
    },
  }
}

function lineSpan(note: CodeNote): string {
  return note.fromLine === note.toLine
    ? `line ${note.fromLine}`
    : `lines ${note.fromLine}-${note.toLine}`
}

function notesForFollowUp(latest: CodeVersion): string | undefined {
  const rows = latest.notes.flatMap((note, index) =>
    note.dismissed === true
      ? []
      : [`- ${noteNumeral(index + 1)} (${note.kind}, ${lineSpan(note)}): ${note.nudge}`],
  )
  if (rows.length === 0) return undefined
  return [
    `Your Code notes on v${latest.version}, which the learner may ask about by number:`,
    ...rows,
  ].join('\n')
}

function notesForReview(previous: CodeVersion, current: CodeAttachment): string {
  const changed = changedRange(previous.text, current.text)
  const rows = previous.notes.map((note, index) => {
    const flags = [
      ...(note.dismissed === true ? ['the learner dismissed it'] : []),
      ...(changed(note.fromLine, note.toLine) ? [`its lines changed in v${current.version}`] : []),
    ]
    return `- ${noteNumeral(index + 1)} ${note.id} (${note.kind}, ${lineSpan(note)}): ${note.nudge}${flags.length > 0 ? ` [${flags.join('; ')}]` : ''}`
  })
  return [
    `Your Code notes on v${previous.version}:`,
    ...rows,
    `Those notes are frozen with v${previous.version}. A note's lines changing is not proof it is fixed: judge v${current.version} on its own text.`,
  ].join('\n')
}

function annotateGuidance(current: CodeAttachment, hintStart: DialLevel<'hint_start'>): string {
  return [
    `The learner sent v${current.version} of their code (codeVersionId "${current.codeVersionId}"). You may call ${ANNOTATE_CODE} to pin 1-${MAX_CODE_NOTES} notes to its lines; the learner sees them in their editor. Most important first. Kinds: mistake (it is wrong), improve (it works but could be better), question (use this whenever you are unsure something is wrong), good (at most one, and it must name the technique done well). Give fewer notes rather than small ones.`,
    `Each note has a one-line nudge (at most ${MAX_NUDGE} characters) and an optional why (at most ${MAX_WHY}). Match the nudge's directness to the learner's hint setting: ${DIAL_SENTENCES.hint_start[hintStart]}`,
    `Never write corrected code in a note; if the learner asks for the fix, give it in chat. Never claim a note is fixed from the diff alone. In your reply, refer to notes as [①], [②] and so on.`,
  ].join('\n\n')
}

interface CodeNotes {
  tool?: AgentTool
  guidance: string
  apply: () => ChatCodeNotesPayload | undefined
}

function prepareCodeNotes(
  learning: LearningStore,
  input: {
    chatId: string
    attachments: readonly MessageAttachment[]
    practice: PracticeProblem | null
    hintStart: DialLevel<'hint_start'>
  },
): CodeNotes | undefined {
  const current = input.attachments.findLast(
    (attachment): attachment is CodeAttachment => attachment.kind === 'code',
  )
  const previous = learning.codeVersions.latest(input.chatId)
  const parts: string[] = []
  if (previous !== undefined && previous.notes.length > 0) {
    const earlier =
      current === undefined ? notesForFollowUp(previous) : notesForReview(previous, current)
    if (earlier !== undefined) parts.push(earlier)
  }
  const state: CodeNotesState = { drafts: undefined }
  let tool: AgentTool | undefined
  if (current !== undefined) {
    if (hasUnfinishedPractice(input.practice)) {
      parts.push(NOTES_OFF)
    } else {
      tool = annotateTool(state, current)
      parts.push(annotateGuidance(current, input.hintStart))
    }
  }
  if (parts.length === 0) return undefined
  return {
    ...(tool !== undefined ? { tool } : {}),
    guidance: ['## Code notes', ...parts].join('\n\n'),
    apply: () => {
      if (current === undefined || state.drafts === undefined) return undefined
      if (learning.codeVersions.read(input.chatId, current.codeVersionId) === undefined) {
        return undefined
      }
      const notes = learning.codeVersions.addNotes(current.codeVersionId, state.drafts)
      return { codeVersionId: current.codeVersionId, version: current.version, notes }
    },
  }
}

export { ANNOTATE_CODE, prepareCodeNotes }
export type { CodeNotes }
