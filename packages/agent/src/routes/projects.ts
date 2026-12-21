import type { Api, Credential, Model } from '@earendil-works/pi-ai'
import { arktypeValidator } from '@hono/arktype-validator'
import type {
  MarkAction,
  PathDecision,
  ProjectDraftResult as ProjectDraftResultShape,
} from '@moko/agent-contract'
import {
  ChatIdParams,
  ChatSummary,
  DirectionDraftRequest,
  MilestoneParams,
  PathHistoryResponse,
  PathPickNote,
  PathGraph,
  PathMarkRequest,
  PathProposalDecision,
  Project,
  ProjectDraftRequest,
  ProjectDraftResult,
  ProjectIdParams,
  ProjectListResponse,
  ProjectChatCreateRequest,
  ProjectCreateRequest,
  ProjectPlan,
  SimplePathRequest,
} from '@moko/agent-contract'
import { InvalidPathGraph, heavyEdit } from '@moko/learning'
import type { LearningStore } from '@moko/learning'
import { type } from 'arktype'

import type { PathDrafter } from '../drafting/drafter.js'
import type { DirectionPlanner } from '../drafting/planning.js'
import type { PolicyGenerator } from '../policy-generation.js'
import type { AgentSession } from '../session.js'
import { modelsForCredential } from '../session/turn.js'
import { checked, factory, failOnInvalid, noContent, normalizeJsonBody } from './shared.js'

const DRAFT_SYSTEM_PROMPT = [
  'You draft a learning Project plan for an adult learner.',
  'Call draft_project exactly once with a concise non-blank title, a clear goal,',
  'a short ordered path of 1–5 non-blank steps, and one non-blank nextStep.',
  'Phrase each step as something the learner will be able to do or show,',
  'e.g. "Parse two flags with clap and print usage on bad input", not a topic name.',
  'Keep every step on the way to the goal; skip anything the learner says they already know.',
  'Do not browse files, run commands, or use any other tool.',
].join(' ')

const DRAFT_PROJECT_PARAMETERS = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Short Project title' },
    goal: { type: 'string', description: 'Learner goal in their words' },
    path: {
      type: 'array',
      items: { type: 'string' },
      minItems: 1,
      maxItems: 5,
      description: 'Ordered suggested steps, one to five',
    },
    nextStep: {
      type: 'string',
      description: 'One concrete suggested next step',
    },
  },
  required: ['title', 'goal', 'path', 'nextStep'],
  additionalProperties: false,
} as const

type DraftTurnResult = { ok: true; plan: ProjectDraftResultShape } | { ok: false; error: string }

async function runDraftTurn(
  session: AgentSession,
  model: Model<Api>,
  credential: Credential,
  body: { goal: string; title?: string },
  stated: readonly string[],
): Promise<DraftTurnResult> {
  const hint = [
    'Draft a learning project plan.',
    ...(body.title === undefined ? [] : [`Title hint: ${body.title}`]),
    `Goal: ${body.goal}`,
    ...(stated.length === 0
      ? []
      : ['What the learner has told Moko about themselves:', ...stated.map((text) => `- ${text}`)]),
  ].join('\n')

  const reply = await modelsForCredential(
    session.models,
    model.provider,
    credential,
  ).completeSimple(
    model,
    {
      systemPrompt: DRAFT_SYSTEM_PROMPT,
      messages: [{ role: 'user', content: hint, timestamp: Date.now() }],
      tools: [
        {
          name: 'draft_project',
          description:
            'Submit the drafted Project plan: non-blank title, goal, 1–5 path steps, and nextStep.',
          parameters: DRAFT_PROJECT_PARAMETERS,
        },
      ],
    },
    { transport: 'sse' },
  )

  if (reply.stopReason === 'error' || reply.stopReason === 'aborted') {
    return {
      ok: false,
      error: reply.errorMessage?.trim() || 'provider request failed',
    }
  }

  const toolCall = reply.content.find(
    (block) => block.type === 'toolCall' && block.name === 'draft_project',
  )
  if (toolCall === undefined || toolCall.type !== 'toolCall') {
    return { ok: false, error: 'model did not draft a project plan' }
  }
  if (toolCall.argumentsError !== undefined) {
    return { ok: false, error: 'model returned an incomplete project draft' }
  }

  const plan = ProjectDraftResult(toolCall.arguments)
  if (plan instanceof type.errors) {
    return { ok: false, error: 'model returned an incomplete project draft' }
  }
  return { ok: true, plan }
}

function pathDecision(learning: LearningStore, decision: PathDecision) {
  return factory.createHandlers(
    arktypeValidator('param', ProjectIdParams, failOnInvalid),
    normalizeJsonBody,
    arktypeValidator('json', PathProposalDecision, failOnInvalid),
    (c) => {
      const { projectId } = c.req.valid('param')
      const { proposalId } = c.req.valid('json')
      const result = learning.decidePathProposal(projectId, proposalId, decision)
      if (result === undefined) return c.json({ error: `unknown project: ${projectId}` }, 404)
      if (result === 'stale') {
        return c.json({ error: 'this path suggestion is no longer pending' }, 409)
      }
      return c.json(checked(Project, result))
    },
  )
}

function pathMark(learning: LearningStore, action: MarkAction) {
  return factory.createHandlers(
    arktypeValidator('param', ProjectIdParams, failOnInvalid),
    normalizeJsonBody,
    arktypeValidator('json', PathMarkRequest, failOnInvalid),
    (c) => {
      const { projectId } = c.req.valid('param')
      const { targetKind, targetId } = c.req.valid('json')
      const result = learning.markPath(projectId, targetKind, targetId, action)
      if (result === undefined) return c.json({ error: `unknown project: ${projectId}` }, 404)
      if (result === 'unknown-target') {
        return c.json({ error: `no ${targetKind} ${targetId} on this direction` }, 404)
      }
      if (result === 'not-markable') {
        return c.json({ error: 'only Read and Design steps are ticked by hand' }, 409)
      }
      return c.json(checked(Project, result))
    },
  )
}

function createProjectHandlers(
  session: AgentSession,
  learning: LearningStore,
  generator?: PolicyGenerator,
  drafter?: PathDrafter,
  planner?: DirectionPlanner,
) {
  return {
    list: factory.createHandlers((c) => {
      const payload = checked(ProjectListResponse, { projects: learning.listProjects() })
      return c.json(payload)
    }),

    draft: factory.createHandlers(
      normalizeJsonBody,
      arktypeValidator('json', ProjectDraftRequest, failOnInvalid),
      async (c) => {
        const body = c.req.valid('json')
        const preparation = await session.prepareTurn()
        if (preparation.status === 'no-account') {
          return c.json({ error: 'sign in before drafting a project' }, 401)
        }
        if (preparation.status === 'no-selection') {
          return c.json({ error: 'select a model before drafting a project' }, 409)
        }
        if (preparation.status === 'catalog-unavailable') {
          return c.json({ error: 'model catalog temporarily unavailable' }, 502)
        }
        try {
          const result = await runDraftTurn(
            session,
            preparation.model,
            preparation.credential,
            body,
            learning.profile
              .promptEntries()
              .filter((entry) => entry.kind === 'stated')
              .map((entry) => entry.text),
          )
          if (!result.ok) {
            return c.json({ error: result.error }, 502)
          }
          return c.json(checked(ProjectDraftResult, result.plan))
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          return c.json({ error: message }, 502)
        }
      },
    ),

    create: factory.createHandlers(
      normalizeJsonBody,
      arktypeValidator('json', ProjectCreateRequest, failOnInvalid),
      (c) => {
        const body = c.req.valid('json')
        const { includeChatId, ...plan } = body
        try {
          const project = learning.createProject(plan, includeChatId)
          return c.json(checked(Project, project), 201)
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          if (message.startsWith('unknown chat:')) {
            return c.json({ error: message }, 404)
          }
          if (message.startsWith('chat already belongs to a project:')) {
            return c.json({ error: message }, 409)
          }
          throw error
        }
      },
    ),

    update: factory.createHandlers(
      arktypeValidator('param', ProjectIdParams, failOnInvalid),
      normalizeJsonBody,
      arktypeValidator('json', ProjectPlan, failOnInvalid),
      (c) => {
        const { projectId } = c.req.valid('param')
        const plan = c.req.valid('json')
        const before = learning.readProject(projectId)
        const updated = learning.updateProject(projectId, plan)
        if (updated === undefined) {
          return c.json({ error: `unknown project: ${projectId}` }, 404)
        }
        if (before !== undefined && before.goal !== updated.goal) {
          generator?.afterGoalEdit(projectId)
        }
        return c.json(checked(Project, updated))
      },
    ),

    acceptPath: pathDecision(learning, 'accept'),
    dismissPath: pathDecision(learning, 'dismiss'),
    markPath: pathMark(learning, 'mark'),
    unmarkPath: pathMark(learning, 'unmark'),

    pathHistory: factory.createHandlers(
      arktypeValidator('param', ProjectIdParams, failOnInvalid),
      (c) => {
        const { projectId } = c.req.valid('param')
        const history = learning.pathHistory(projectId)
        if (history === undefined) return c.json({ error: `unknown project: ${projectId}` }, 404)
        return c.json(checked(PathHistoryResponse, { history }))
      },
    ),

    useSimplePath: factory.createHandlers(
      arktypeValidator('param', ProjectIdParams, failOnInvalid),
      normalizeJsonBody,
      arktypeValidator('json', SimplePathRequest, failOnInvalid),
      (c) => {
        const { projectId } = c.req.valid('param')
        const project = learning.useSimplePath(projectId, c.req.valid('json'))
        if (project === undefined) return c.json({ error: `unknown project: ${projectId}` }, 404)
        return c.json(checked(Project, project))
      },
    ),

    removeMilestone: factory.createHandlers(
      arktypeValidator('param', MilestoneParams, failOnInvalid),
      (c) => {
        const { projectId, milestoneId } = c.req.valid('param')
        try {
          const project = learning.removeMilestone(projectId, milestoneId)
          if (project === undefined) {
            return c.json({ error: `no direction on project: ${projectId}` }, 404)
          }
          return c.json(checked(Project, project))
        } catch (error) {
          if (error instanceof InvalidPathGraph) return c.json({ error: error.message }, 409)
          throw error
        }
      },
    ),

    undoPathPick: factory.createHandlers(
      arktypeValidator('param', ChatIdParams.merge({ pickId: type('string.uuid') }), failOnInvalid),
      (c) => {
        const { chatId, pickId } = c.req.valid('param')
        const undone = learning.undoPathPick(chatId, pickId)
        if (undone === undefined) return c.json({ error: `unknown pick: ${pickId}` }, 404)
        if (undone === 'stale') {
          return c.json({ error: 'the Suggested next has changed since this pick' }, 409)
        }
        drafter?.detailSuggestedNext(undone.projectId)
        return c.json(checked(PathPickNote, undone.pick))
      },
    ),

    updateDirection: factory.createHandlers(
      arktypeValidator('param', ProjectIdParams, failOnInvalid),
      normalizeJsonBody,
      arktypeValidator('json', PathGraph, failOnInvalid),
      (c) => {
        const { projectId } = c.req.valid('param')
        const current = learning.readProject(projectId)?.graph
        if (current === undefined) {
          return c.json({ error: `no direction on project: ${projectId}` }, 404)
        }
        const refused = heavyEdit(current, c.req.valid('json'))
        if (refused !== undefined) return c.json({ error: refused }, 409)
        try {
          const project = learning.updateDirection(projectId, c.req.valid('json'))
          if (project === undefined)
            return c.json({ error: `no direction on project: ${projectId}` }, 404)
          drafter?.detailSuggestedNext(projectId)
          return c.json(checked(Project, learning.readProject(projectId) ?? project))
        } catch (error) {
          if (error instanceof InvalidPathGraph) return c.json({ error: error.message }, 409)
          throw error
        }
      },
    ),

    draftDirection: factory.createHandlers(
      arktypeValidator('param', ProjectIdParams, failOnInvalid),
      normalizeJsonBody,
      arktypeValidator('json', DirectionDraftRequest, failOnInvalid),
      async (c) => {
        const { projectId } = c.req.valid('param')
        if (learning.readProject(projectId) === undefined) {
          return c.json({ error: `unknown project: ${projectId}` }, 404)
        }
        if (drafter === undefined) return c.json({ error: 'drafting is unavailable' }, 503)
        const { chatId, ...input } = c.req.valid('json')
        const result =
          chatId === undefined
            ? await drafter.draftDirection(projectId, input)
            : planner === undefined
              ? ({ ok: false, error: 'planning is unavailable' } as const)
              : await planner.justPlan(projectId, chatId)
        if (!result.ok) return c.json({ error: result.error }, 502)
        return c.json(checked(Project, learning.readProject(projectId)))
      },
    ),

    checkSources: factory.createHandlers(
      arktypeValidator('param', ProjectIdParams, failOnInvalid),
      async (c) => {
        const { projectId } = c.req.valid('param')
        if (learning.readProject(projectId)?.graph === undefined) {
          return c.json({ error: `no direction on project: ${projectId}` }, 404)
        }
        if (drafter === undefined) return c.json({ error: 'drafting is unavailable' }, 503)
        const result = await drafter.checkSources(projectId)
        if (!result.ok) return c.json({ error: result.error }, 502)
        return c.json(checked(Project, learning.readProject(projectId)))
      },
    ),

    delete: factory.createHandlers(
      arktypeValidator('param', ProjectIdParams, failOnInvalid),
      (c) => {
        const { projectId } = c.req.valid('param')
        if (!learning.deleteProject(projectId)) {
          return c.json({ error: `unknown project: ${projectId}` }, 404)
        }
        return noContent()
      },
    ),

    createChat: factory.createHandlers(
      arktypeValidator('param', ProjectIdParams, failOnInvalid),
      normalizeJsonBody,
      arktypeValidator('json', ProjectChatCreateRequest, failOnInvalid),
      (c) => {
        const { projectId } = c.req.valid('param')
        const project = learning.readProject(projectId)
        if (project === undefined) {
          return c.json({ error: `unknown project: ${projectId}` }, 404)
        }
        const milestoneId = c.req.valid('json')?.milestoneId ?? null
        if (milestoneId !== null && !project.graph?.milestones.some((m) => m.id === milestoneId)) {
          return c.json({ error: `unknown milestone: ${milestoneId}` }, 400)
        }
        const chat = learning.createChat(projectId, milestoneId)
        return c.json(checked(ChatSummary, chat), 201)
      },
    ),
  }
}

export { createProjectHandlers }
