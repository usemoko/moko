import type { Api, Credential, Model } from '@earendil-works/pi-ai'
import type {
  GenerationInputs,
  GenerationProfileEntry,
  GenerationTrigger,
  LearningStore,
  PolicyScope,
  ProposedValue,
} from '@moko/learning'
import { DEFAULT_DIAL_LEVELS, DIAL_ORDER, TEACHING_DIALS } from '@moko/learning/policy-renderer'
import { type } from 'arktype'

import type { ActiveModelSelection, AgentSession } from './session.js'
import { modelsForCredential } from './session/turn.js'

const GENERATION_TOOL = 'propose_teaching_policy'

function dialLine(dial: (typeof DIAL_ORDER)[number]): string {
  const { levels, learnerOnly } = TEACHING_DIALS[dial]
  const open = (levels as readonly string[]).filter(
    (level) => !(learnerOnly as readonly string[]).includes(level),
  )
  const only = learnerOnly.length > 0 ? ` (${learnerOnly.join(', ')} is learner-only)` : ''
  return `- ${dial}: ${open.join(' | ')}${only}`
}

const GENERATION_SYSTEM_PROMPT = [
  'You set the starting Teaching policy for one learning Project or Standalone chat.',
  `Call ${GENERATION_TOOL} exactly once. Do not use any other tool.`,
  'Write a short objective analysis of what the cited evidence shows, then propose dial levels.',
  'Levels are listed from most support to least support:',
  ...DIAL_ORDER.map(dialLine),
  `Defaults: ${DIAL_ORDER.map((dial) => `${dial} ${DEFAULT_DIAL_LEVELS[dial]}`).join(', ')}.`,
  'Rules: move each dial at most one step from its default.',
  'Adding support must cite at least one partial or not-yet prior attempt, a Stated background entry, or an Observed entry; entries marked framing only never count.',
  'Reducing support must cite at least two Independent solved prior attempts; profile entries never count.',
  'Never propose a learner-only level or a locked dial. Cite only ids listed in the input.',
  'Propose nothing for a dial the evidence does not speak to.',
].join('\n')

const GENERATION_PARAMETERS = {
  type: 'object',
  properties: {
    analysis: { type: 'string', description: 'Objective analysis, at most 800 characters' },
    values: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          dial: { type: 'string', enum: [...DIAL_ORDER] },
          level: { type: 'string' },
          tag: { type: 'string', description: 'Existing Concept tag, only on reruns' },
          citedIds: { type: 'array', items: { type: 'string' } },
          reason: { type: 'string', description: 'One short sentence for the learner' },
        },
        required: ['dial', 'level', 'citedIds', 'reason'],
        additionalProperties: false,
      },
    },
  },
  required: ['analysis', 'values'],
  additionalProperties: false,
} as const

const GenerationOutput = type({
  analysis: 'string',
  values: type({
    dial: 'string',
    level: 'string',
    'tag?': 'string',
    citedIds: 'string[]',
    'reason?': 'string',
  }).array(),
})

interface Prepared {
  model: Model<Api>
  credential: Credential
  selection: ActiveModelSelection
}

interface PolicyGenerator {
  afterTurn: (chatId: string, prepared: Prepared) => void
  afterReuseConsent: (projectId: string) => void
  afterGoalEdit: (projectId: string) => void
}

function inputText(inputs: GenerationInputs): string {
  const lines: string[] = []
  if (inputs.project !== undefined) {
    lines.push(`Project: ${inputs.project.title}`, `Goal: ${inputs.project.goal}`)
    lines.push('Path:', ...inputs.project.path.map((step, index) => `${index + 1}. ${step}`))
  } else {
    lines.push(`Standalone topic: ${inputs.topic ?? '(untitled chat)'}`)
  }
  lines.push(
    inputs.firstRun
      ? 'This is the first generation: set scope-wide values only, no tag values.'
      : `This is a rerun. Existing Concept tags you may set values on: ${inputs.tags.join(', ') || '(none)'}`,
  )
  lines.push(
    `Locked dials (do not propose): ${
      inputs.locked
        .map(({ dial, tag }) => (tag === null ? dial : `${dial} for ${tag}`))
        .join(', ') || '(none)'
    }`,
  )
  if (inputs.attempts.length > 0) {
    lines.push('Prior knowledge (Reused attempts from other Projects):')
    for (const attempt of inputs.attempts) {
      lines.push(
        `- id ${attempt.attemptId} from ${attempt.originProject}; ${attempt.help}; outcome ${attempt.outcome}; tags: ${attempt.tags.join(', ') || 'none'}`,
        `  Problem: ${attempt.statement}`,
        `  Response: ${attempt.response}`,
        ...(attempt.feedback !== null ? [`  Feedback: ${attempt.feedback}`] : []),
      )
    }
  }
  if (inputs.profile.length > 0) {
    lines.push('Learner profile entries:')
    for (const entry of inputs.profile) {
      lines.push(`- id ${entry.id}${entry.citable ? '' : ' (framing only)'}: ${entry.text}`)
    }
  }
  return lines.join('\n')
}

function createPolicyGenerator(session: AgentSession, learning: LearningStore): PolicyGenerator {
  const inflight = new Set<string>()
  const keyOf = (scope: PolicyScope): string => `${scope.kind}:${scope.id}`

  const profileEntries = (): GenerationProfileEntry[] =>
    learning.profile.isPaused()
      ? []
      : learning.profile.activeEntries().map((entry) => ({
          id: entry.id,
          text: entry.text,
          citable: entry.kind === 'observed' || entry.category === 'background',
        }))

  const gather = (scope: PolicyScope, selection: ActiveModelSelection) => {
    const confirmed =
      scope.kind === 'project' &&
      learning.reuse.isConfirmed(scope.id, selection.provider, selection.account)
    const reused = confirmed ? learning.reuse.select(scope.id, '') : []
    return learning.generation.inputs(scope, reused, profileEntries())
  }

  const call = async (inputs: GenerationInputs, prepared: Prepared, runId: string) => {
    const reply = await modelsForCredential(
      session.models,
      prepared.model.provider,
      prepared.credential,
    ).completeSimple(
      prepared.model,
      {
        systemPrompt: GENERATION_SYSTEM_PROMPT,
        messages: [{ role: 'user', content: inputText(inputs), timestamp: Date.now() }],
        tools: [
          {
            name: GENERATION_TOOL,
            description: 'Submit the objective analysis and the proposed dial levels.',
            parameters: GENERATION_PARAMETERS,
          },
        ],
      },
      { transport: 'sse' },
    )
    if (reply.stopReason === 'error' || reply.stopReason === 'aborted') {
      learning.generation.fail(runId, reply.errorMessage?.trim() || 'provider request failed')
      return
    }
    const toolCall = reply.content.find(
      (block) => block.type === 'toolCall' && block.name === GENERATION_TOOL,
    )
    if (toolCall === undefined || toolCall.type !== 'toolCall' || toolCall.argumentsError) {
      learning.generation.fail(runId, 'model did not propose a teaching policy')
      return
    }
    const output = GenerationOutput(toolCall.arguments)
    if (output instanceof type.errors) {
      learning.generation.fail(runId, 'model returned a malformed teaching policy')
      return
    }
    const values: ProposedValue[] = output.values.map((value) => ({
      ...value,
      reason: value.reason ?? '',
    }))
    learning.generation.apply(runId, inputs, {
      model: prepared.model.id,
      analysis: output.analysis,
      values,
    })
  }

  const launch = (
    scope: PolicyScope,
    trigger: GenerationTrigger,
    prepared: Prepared,
    inputs: GenerationInputs,
  ): void => {
    const key = keyOf(scope)
    inflight.add(key)
    const runId = learning.generation.begin(
      scope,
      trigger,
      inputs.attempts.map(({ attemptId }) => attemptId),
    )
    void call(inputs, prepared, runId)
      .catch((error: unknown) => {
        try {
          learning.generation.fail(runId, error instanceof Error ? error.message : String(error))
        } catch {
          return
        }
      })
      .finally(() => inflight.delete(key))
  }

  const citable = (inputs: GenerationInputs): boolean =>
    inputs.attempts.length > 0 || inputs.profile.some((entry) => entry.citable)

  const triggerLater = (scope: PolicyScope, trigger: GenerationTrigger): void => {
    const key = keyOf(scope)
    if (inflight.has(key)) return
    inflight.add(key)
    void session
      .prepareTurn()
      .then((preparation) => {
        inflight.delete(key)
        if (preparation.status !== 'ready') return
        const inputs = gather(scope, preparation.selection)
        if (inputs === undefined || !citable(inputs)) return
        launch(scope, trigger, preparation, inputs)
      })
      .catch(() => inflight.delete(key))
  }

  return {
    afterTurn: (chatId, prepared) => {
      const scope = learning.policy.scopeForChat(chatId)
      if (scope === undefined || inflight.has(keyOf(scope))) return
      const inputs = gather(scope, prepared.selection)
      if (inputs === undefined) return
      const seen = learning.generation.seenAttemptIds(scope)
      if (inputs.attempts.some(({ attemptId }) => !seen.has(attemptId))) {
        launch(scope, 'reuse', prepared, inputs)
        return
      }
      if (inputs.profile.some((entry) => entry.citable) && !learning.generation.hasReplies(scope)) {
        launch(scope, 'profile', prepared, inputs)
      }
    },
    afterReuseConsent: (projectId) => triggerLater({ kind: 'project', id: projectId }, 'reuse'),
    afterGoalEdit: (projectId) => triggerLater({ kind: 'project', id: projectId }, 'goal'),
  }
}

export { createPolicyGenerator, GENERATION_TOOL }
export type { PolicyGenerator }
