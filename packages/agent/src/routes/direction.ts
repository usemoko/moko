import { arktypeValidator } from '@hono/arktype-validator'
import {
  ChatSummary,
  DirectionAcceptRequest,
  DirectionGoalRequest,
  Project,
  ProjectIdParams,
} from '@moko/agent-contract'
import type { LearningStore } from '@moko/learning'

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
        const offered = plan?.proposalId === proposalId ? plan.remember : []
        if (remember.some((text) => !offered.includes(text))) {
          return c.json({ error: 'only offered entries can be remembered' }, 400)
        }
        const decided = learning.decidePathProposal(projectId, proposalId, 'accept')
        if (decided === undefined) return c.json({ error: `unknown project: ${projectId}` }, 404)
        if (decided === 'stale') {
          return c.json({ error: 'that suggestion was replaced or already decided' }, 409)
        }
        for (const text of remember) learning.profile.create({ text })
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
  }
}

export { createDirectionHandlers }
