import type { TeachingTurnMode } from '@moko/agent-contract'
import {
  PROFILE_ENTRY_MAX_LENGTH,
  PROFILE_OBSERVED_CAP,
  PROFILE_STATED_CAP,
} from '@moko/agent-contract/learner-profile'
import type { PromptProfileEntry } from '@moko/learning/learner-profile'
import {
  DIAL_SENTENCES,
  POLICY_TAG_LINE_CAP,
  POLICY_TAG_MAX_LENGTH,
} from '@moko/learning/policy-renderer'
import type { DialLevels, TeachingDial } from '@moko/learning/policy-renderer'
import { CONCEPT_TAG_SOFT_CAP } from '@moko/learning/scope-state'
import type { ScopeAttempt, ScopeState } from '@moko/learning/scope-state'
import { buildTeachingPrompt } from '@moko/learning/teaching'
import type { PromptSectionId, TeachingPromptInput } from '@moko/learning/teaching'
import { expect } from 'vite-plus/test'

import type { AnthropicCalls, MessagesRequest } from '../chat/helpers'

const ADAPTIVE_CONTEXT_TOKEN_BUDGET = 1_500

const TURN_MODES: readonly TeachingTurnMode[] = ['normal', 'problem', 'help', 'feedback']

type AtCapInput = Partial<Omit<TeachingPromptInput, 'mode'>>

interface BudgetedSection {
  id: PromptSectionId
  atCap: (mode: TeachingTurnMode) => AtCapInput
}

function longest(sentences: Readonly<Record<string, string>>): string {
  return Object.entries(sentences).reduce((a, b) => (b[1].length > a[1].length ? b : a))[0]
}

function longestDialLevels(): DialLevels {
  const dials = Object.keys(DIAL_SENTENCES) as TeachingDial[]
  return Object.fromEntries(
    dials.map((dial) => [dial, longest(DIAL_SENTENCES[dial])]),
  ) as unknown as DialLevels
}

function scopeAttemptAtCap(id: string, reused: boolean): ScopeAttempt {
  return {
    attemptId: `00000000-0000-4000-8000-${id.padStart(12, '0')}`,
    problemId: `00000000-0000-4000-9000-${id.padStart(12, '0')}`,
    help: 'independent',
    outcome: 'not_yet',
    misconception: 'm'.repeat(160),
    corrected: true,
    reused,
  }
}

function scopeStateAtCap(): ScopeState {
  const tags = Array.from({ length: CONCEPT_TAG_SOFT_CAP }, (_, index) =>
    `${index}`.padStart(40, 't'),
  )
  return {
    tags,
    byTag: tags.map((tag, index) => ({
      tag,
      attempts: [0, 1, 2].map((n) => scopeAttemptAtCap(`${index}${n}`, false)),
      checks: ['answered', 'missed', 'skipped'],
    })),
    priorKnowledge: [0, 1, 2].map((n) => ({
      ...scopeAttemptAtCap(`9${n}`, true),
      originProject: 'o'.repeat(72),
      tags: tags.slice(0, 2),
    })),
    untagged: [],
  }
}

function profileAtCap(): PromptProfileEntry[] {
  const entry = (n: number, kind: 'stated' | 'observed'): PromptProfileEntry => ({
    id: `${n}`.padStart(8, 'p'),
    kind,
    text: 'w'.repeat(PROFILE_ENTRY_MAX_LENGTH),
  })
  return [
    ...Array.from({ length: PROFILE_STATED_CAP }, (_, n) => entry(n, 'stated')),
    ...Array.from({ length: PROFILE_OBSERVED_CAP }, (_, n) => entry(100 + n, 'observed')),
    ...Array.from({ length: PROFILE_STATED_CAP }, (_, n) => entry(200 + n, 'stated')),
  ]
}

const BUDGETED_SECTIONS: BudgetedSection[] = [
  {
    id: 'policy',
    atCap: () => ({
      policy: {
        snapshotId: null,
        levels: longestDialLevels(),
        tagLevels: Object.fromEntries(
          Array.from({ length: POLICY_TAG_LINE_CAP + 1 }, (_, index) => [
            `${index}`.padEnd(POLICY_TAG_MAX_LENGTH + 10, 'x'),
            longestDialLevels(),
          ]),
        ),
      },
    }),
  },
  {
    id: 'scope-state',
    atCap: () => ({ activeTags: scopeStateAtCap().tags, scopeState: scopeStateAtCap() }),
  },
  {
    id: 'profile',
    atCap: () => ({ profile: profileAtCap() }),
  },
]

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4)
}

interface AdaptiveContextMeasure {
  tokens: number
  text: string
  sectionIds: PromptSectionId[]
}

function adaptiveContextAtCap(
  mode: TeachingTurnMode,
  sections: readonly BudgetedSection[] = BUDGETED_SECTIONS,
): AdaptiveContextMeasure {
  const input: TeachingPromptInput = Object.assign(
    { mode },
    ...sections.map((section) => section.atCap(mode)),
  )
  const ids = new Set(sections.map(({ id }) => id))
  const measured = buildTeachingPrompt(input).sections.filter(({ id }) => ids.has(id))
  const text = measured.map((section) => section.text).join('\n\n')
  return {
    tokens: estimateTokens(text),
    text,
    sectionIds: [...new Set(measured.map(({ id }) => id))],
  }
}

async function requestsDuring(
  api: AnthropicCalls,
  run: () => Promise<unknown>,
): Promise<MessagesRequest[]> {
  const before = api.messages.length
  await run()
  return api.messages.slice(before)
}

async function expectOneProviderCallPerTurn(
  api: AnthropicCalls,
  turn: () => Promise<unknown>,
): Promise<MessagesRequest> {
  const requests = await requestsDuring(api, turn)
  expect(requests, 'provider calls made by one ordinary turn').toHaveLength(1)
  return requests[0]!
}

function expectNoPreparedSolution(
  requests: readonly MessagesRequest[],
  solutions: readonly string[],
): void {
  const leaks: string[] = []
  for (const [index, request] of requests.entries()) {
    const body = JSON.stringify(request.body)
    for (const solution of solutions) {
      if (body.includes(JSON.stringify(solution).slice(1, -1))) {
        leaks.push(`request ${index} carries ${JSON.stringify(solution)}`)
      }
    }
  }
  expect(leaks, 'Prepared-solution text in outbound requests').toEqual([])
}

type GenerationScopeOf = (request: MessagesRequest) => string | null

function generationCallsByScope(
  requests: readonly MessagesRequest[],
  scopeOf: GenerationScopeOf,
): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const request of requests) {
    const scope = scopeOf(request)
    if (scope !== null) counts[scope] = (counts[scope] ?? 0) + 1
  }
  return counts
}

function expectAtMostOneGenerationCallPerScope(
  requests: readonly MessagesRequest[],
  scopeOf: GenerationScopeOf,
): void {
  const repeated = Object.entries(generationCallsByScope(requests, scopeOf)).filter(
    ([, count]) => count > 1,
  )
  expect(
    Object.fromEntries(repeated),
    'scopes with more than one generation call in one trigger',
  ).toEqual({})
}

function expectNoGenerationCall(
  requests: readonly MessagesRequest[],
  scopeOf: GenerationScopeOf,
): void {
  expect(generationCallsByScope(requests, scopeOf), 'generation calls').toEqual({})
}

export {
  ADAPTIVE_CONTEXT_TOKEN_BUDGET,
  expectAtMostOneGenerationCallPerScope,
  expectNoGenerationCall,
  generationCallsByScope,
  adaptiveContextAtCap,
  BUDGETED_SECTIONS,
  estimateTokens,
  expectNoPreparedSolution,
  expectOneProviderCallPerTurn,
  requestsDuring,
  TURN_MODES,
}
export type { AdaptiveContextMeasure, AtCapInput, BudgetedSection, GenerationScopeOf }
