import { arktypeValidator } from '@hono/arktype-validator'
import {
  ChatSummary,
  DirectionAcceptRequest,
  DirectionGoalRequest,
  MilestoneParams,
  MilestoneWhy,
  Project,
  ProjectIdParams,
} from '@moko/agent-contract'
import type { LearningStore } from '@moko/learning'

import { readBrief } from '../drafting/brief.js'
import type { PathDrafter } from '../drafting/drafter.js'
import type { DirectionPlanner } from '../drafting/planning.js'
import { checked, factory, failOnInvalid, normalizeJsonBody } from './shared.js'

function createDirectionHandlers(
  learning: LearningStore,
  drafter: PathDrafter,
  _planner: DirectionPlanner,
) {
  return {
    dismissBanner: factory.createHandlers(
      arktypeValidator('param', ProjectIdParams, failOnInvalid),
      (c) => {
        const { projectId } = c.req.valid('param')
        if (learning.readProject(projectId) === undefined) {
          return c.json({ error: `unknown project: ${projectId}` }, 404)
        }
        learning.plans.dismissBanner(projectId)
        return c.json(checked(Project, learning.readProject(projectId)))
      },
    ),

    startPlan: factory.createHandlers(
      arktypeValidator('param', ProjectIdParams, failOnInvalid),
      (c) => {
        const { projectId } = c.req.valid('param')
        const chat = learning.startDirectionPlan(projectId)
        if (chat === undefined) return c.json({ error: `unknown project: ${projectId}` }, 404)
        return c.json(checked(ChatSummary, chat), 201)
      },
    ),

    accept: factory.createHandlers(
      arktypeValidator('param', ProjectIdParams, failOnInvalid),
      normalizeJsonBody,
      arktypeValidator('json', DirectionAcceptRequest, failOnInvalid),
      (c) => {
        const { projectId } = c.req.valid('param')
        const { proposalId, remember } = c.req.valid('json')
        if (learning.readProject(projectId) === undefined) {
          return c.json({ error: `unknown project: ${projectId}` }, 404)
        }
        const plan = learning.plans.latest(projectId)
        const waiting = learning.readProject(projectId)?.pathProposal
        const fromPlan =
          plan !== undefined &&
          (plan.proposalId === proposalId ||
            (waiting?.id === proposalId &&
              'graph' in waiting &&
              waiting.sourceChatId === plan.chatId))
        const offered = fromPlan ? plan.remember : []
        if (remember.some((text) => !offered.includes(text))) {
          return c.json({ error: 'only offered entries can be remembered' }, 400)
        }
        const decided = learning.decidePathProposal(projectId, proposalId, 'accept')
        if (decided === undefined) return c.json({ error: `unknown project: ${projectId}` }, 404)
        if (decided === 'stale') {
          return c.json({ error: 'that suggestion was replaced or already decided' }, 409)
        }
        for (const text of remember) learning.profile.create({ text })
        if (fromPlan) {
          for (const thread of plan.threads ?? []) {
            for (const chatId of thread.chatIds) {
              if (learning.readChat(chatId)?.chat.projectId === projectId) {
                learning.chatCards.setThread(chatId, thread.name)
              }
            }
          }
        }
        drafter.detailSuggestedNext(projectId)
        return c.json(checked(Project, learning.readProject(projectId)))
      },
    ),

    decideGoal: factory.createHandlers(
      arktypeValidator('param', ProjectIdParams, failOnInvalid),
      normalizeJsonBody,
      arktypeValidator('json', DirectionGoalRequest, failOnInvalid),
      (c) => {
        const { projectId } = c.req.valid('param')
        const { decision } = c.req.valid('json')
        const project = learning.readProject(projectId)
        if (project === undefined) return c.json({ error: `unknown project: ${projectId}` }, 404)
        const plan = learning.plans.latest(projectId)
        if (plan?.refinedGoal === undefined) {
          return c.json({ error: 'no refined goal is waiting for this Project' }, 409)
        }
        if (decision === 'use') {
          learning.updateProject(projectId, {
            title: project.title,
            goal: plan.refinedGoal,
            path: project.path,
            nextStep: project.nextStep,
          })
        }
        learning.plans.update(plan.chatId, { goalDecision: decision })
        return c.json(checked(Project, learning.readProject(projectId)))
      },
    ),

    detail: factory.createHandlers(
      arktypeValidator('param', ProjectIdParams, failOnInvalid),
      (c) => {
        const { projectId } = c.req.valid('param')
        if (learning.readProject(projectId)?.graph === undefined) {
          return c.json({ error: `no direction on project: ${projectId}` }, 404)
        }
        drafter.detailSuggestedNext(projectId)
        return c.json(checked(Project, learning.readProject(projectId)))
      },
    ),

    why: factory.createHandlers(arktypeValidator('param', MilestoneParams, failOnInvalid), (c) => {
      const { projectId, milestoneId } = c.req.valid('param')
      const milestone = learning
        .readProject(projectId)
        ?.graph?.milestones.find((item) => item.id === milestoneId)
      if (milestone === undefined) {
        return c.json({ error: `no milestone ${milestoneId} on this direction` }, 404)
      }
      const stored = learning.pathBrief(projectId)
      const brief = readBrief(stored?.brief)
      const tags = new Set(milestone.conceptTags.map((tag) => tag.trim().toLowerCase()))
      const summaries = new Map(brief?.concepts.map((concept) => [concept.tag, concept.summary]))
      const sources = new Map(brief?.sources.map((source) => [source.id, source]))
      return c.json(
        checked(MilestoneWhy, {
          grounding: brief === undefined || stored === undefined ? 'none' : stored.grounding,
          concepts: milestone.conceptTags.map((tag) => {
            const summary = summaries.get(tag.trim().toLowerCase())
            return summary === undefined || summary.trim() === '' ? { tag } : { tag, summary }
          }),
          prerequisites: (brief?.edges ?? [])
            .filter((edge) => tags.has(edge.concept))
            .map((edge) => {
              const source = edge.source === undefined ? undefined : sources.get(edge.source)
              return {
                concept: edge.concept,
                requires: edge.requires,
                ...(source === undefined
                  ? {}
                  : {
                      source: {
                        title: source.title,
                        ...(source.url === undefined ? {} : { url: source.url }),
                      },
                    }),
              }
            }),
        }),
      )
    }),
  }
}

export { createDirectionHandlers }
