import type { Api, Credential, Model } from '@earendil-works/pi-ai'
import { arktypeValidator } from '@hono/arktype-validator'
import type { ProjectDraftResult as ProjectDraftResultShape } from '@moko/agent-contract'
import {
  ChatSummary,
  Project,
  ProjectDraftRequest,
  ProjectDraftResult,
  ProjectIdParams,
  ProjectListResponse,
  ProjectCreateRequest,
  ProjectPlan,
} from '@moko/agent-contract'
import type { LearningStore } from '@moko/learning'
import { type } from 'arktype'

import type { PolicyGenerator } from '../policy-generation.js'
import type { AgentSession } from '../session.js'
import { modelsForCredential } from '../session/turn.js'
import { checked, factory, failOnInvalid, noContent, normalizeJsonBody } from './shared.js'

const DRAFT_SYSTEM_PROMPT = [
  'You draft a learning Project plan for an adult learner.',
  'Call draft_project exactly once with a concise non-blank title, a clear goal,',
  'a short ordered path of 1–5 non-blank steps, and one non-blank nextStep.',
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
): Promise<DraftTurnResult> {
  const hint =
    body.title === undefined
      ? `Draft a learning project plan.\nGoal: ${body.goal}`
      : `Draft a learning project plan.\nTitle hint: ${body.title}\nGoal: ${body.goal}`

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

function createProjectHandlers(
  session: AgentSession,
  learning: LearningStore,
  generator?: PolicyGenerator,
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
      (c) => {
        const { projectId } = c.req.valid('param')
        if (learning.readProject(projectId) === undefined) {
          return c.json({ error: `unknown project: ${projectId}` }, 404)
        }
        const chat = learning.createChat(projectId)
        return c.json(checked(ChatSummary, chat), 201)
      },
    ),
  }
}

export { createProjectHandlers }
