import { PROFILE_STATED_CATEGORIES } from '@moko/agent-contract/learner-profile'
import type { ProfileDialLink, ProfileStatedCategory } from '@moko/agent-contract/learner-profile'
import type { ProfileNoteProposal } from '@moko/learning'

const PROFILE_NOTE_KINDS = ['profile-entry', 'profile-merge'] as const

const PROFILE_NOTE_PROPERTIES = {
  entryKind: { type: 'string', enum: ['stated', 'observed'] },
  category: { type: 'string', enum: [...PROFILE_STATED_CATEGORIES] },
  text: { type: 'string' },
  quotes: { type: 'array', items: { type: 'string' } },
  attemptIds: { type: 'array', items: { type: 'string' } },
  entryId: { type: 'string' },
  entryIds: { type: 'array', items: { type: 'string' } },
  dialLink: {
    type: 'object',
    properties: { dial: { type: 'string' }, level: { type: 'string' } },
  },
} as const

const PROFILE_NOTE_GUIDANCE = [
  'kind "profile-entry": record something durable about the learner for the global Learner profile.',
  'Use entryKind "stated" for what the learner said about themselves; quote their words in quotes and set category to "background" (what they already know or do), "preference" (how they like explanations) or "interest" (topics to draw examples from). A stated entry may carry dialLink {dial, level} only when the learner asked for that Teaching dial level everywhere.',
  'Use entryKind "observed" for a pattern you noticed in how teaching lands; cite quotes of learner messages and/or attemptIds, and give no category. Word background as familiarity, never as a level.',
  'To add new evidence to an entry shown in the Learner profile this turn, pass its id as entryId.',
  'kind "profile-merge": when two profile entries shown this turn conflict or overlap, pass both ids as entryIds and one reconciled text.',
  'Entry text: one short paraphrase (at most 90 characters). Never include Project names, source titles or copied attempt text. Never record mastery, scores or labels.',
].join(' ')

function readString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key]
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

function readStrings(record: Record<string, unknown>, key: string): string[] | undefined {
  const value = record[key]
  if (value === undefined || value === null) return []
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) return undefined
  return (value as string[]).map((item) => item.trim()).filter((item) => item.length > 0)
}

function readDialLink(
  record: Record<string, unknown>,
): { dial: string; level: string } | null | undefined {
  const value = record.dialLink
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'object') return null
  const link: Record<string, unknown> = { ...value }
  const dial = readString(link, 'dial')
  const level = readString(link, 'level')
  return dial === undefined || level === undefined ? null : { dial, level }
}

function readCategory(record: Record<string, unknown>): ProfileStatedCategory | null | undefined {
  const value = record.category
  if (value === undefined || value === null) return undefined
  return PROFILE_STATED_CATEGORIES.find((category) => category === value) ?? null
}

function isProfileNoteKind(kind: unknown): kind is (typeof PROFILE_NOTE_KINDS)[number] {
  return PROFILE_NOTE_KINDS.some((known) => known === kind)
}

function parseProfileNote(params: unknown, id: string): ProfileNoteProposal | undefined {
  if (params === null || typeof params !== 'object') return undefined
  const record: Record<string, unknown> = { ...params }
  const text = readString(record, 'text')
  if (text === undefined) return undefined
  if (record.kind === 'profile-merge') {
    const entryIds = readStrings(record, 'entryIds')
    if (entryIds?.length !== 2) return undefined
    return { kind: 'profile-merge', id, entryIds: [entryIds[0]!, entryIds[1]!], text }
  }
  if (record.kind !== 'profile-entry') return undefined
  const entryKind = record.entryKind
  if (entryKind !== 'stated' && entryKind !== 'observed') return undefined
  const quotes = readStrings(record, 'quotes')
  const attemptIds = readStrings(record, 'attemptIds')
  const dialLink = readDialLink(record)
  const category = readCategory(record)
  if (quotes === undefined || attemptIds === undefined || dialLink === null || category === null) {
    return undefined
  }
  const entryId = readString(record, 'entryId')
  return {
    kind: 'profile-entry',
    id,
    entryKind,
    text,
    quotes,
    attemptIds,
    ...(entryId !== undefined ? { entryId } : {}),
    ...(category !== undefined ? { category } : {}),
    ...(dialLink !== undefined ? { dialLink: dialLink as ProfileDialLink } : {}),
  }
}

export {
  isProfileNoteKind,
  parseProfileNote,
  PROFILE_NOTE_GUIDANCE,
  PROFILE_NOTE_KINDS,
  PROFILE_NOTE_PROPERTIES,
}
