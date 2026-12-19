import { ChatSummary, MilestoneWhy, PathPickNote, Project } from '@moko/agent-contract'

import { agentClient, readChecked } from './agent-client'

function startDirectionPlan(projectId: string): Promise<ChatSummary> {
  return readChecked(
    agentClient.projects[':projectId'].direction.plan.$post({ param: { projectId } }),
    ChatSummary,
  )
}

function dismissDirectionBanner(projectId: string): Promise<Project> {
  return readChecked(
    agentClient.projects[':projectId'].direction.banner.dismiss.$post({ param: { projectId } }),
    Project,
  )
}

function justPlanIt(projectId: string, chatId: string): Promise<Project> {
  return readChecked(
    agentClient.projects[':projectId'].direction.draft.$post({
      param: { projectId },
      json: { chatId },
    }),
    Project,
  )
}

function acceptDirection(
  projectId: string,
  proposalId: string,
  remember: string[],
): Promise<Project> {
  return readChecked(
    agentClient.projects[':projectId'].direction.accept.$post({
      param: { projectId },
      json: { proposalId, remember },
    }),
    Project,
  )
}

function decideDirectionGoal(projectId: string, decision: 'use' | 'keep'): Promise<Project> {
  return readChecked(
    agentClient.projects[':projectId'].direction.goal.$post({
      param: { projectId },
      json: { decision },
    }),
    Project,
  )
}

function retryDetailing(projectId: string): Promise<Project> {
  return readChecked(
    agentClient.projects[':projectId'].direction.detail.$post({ param: { projectId } }),
    Project,
  )
}

function undoPathPick(chatId: string, pickId: string): Promise<PathPickNote> {
  return readChecked(
    agentClient.chats[':chatId']['path-picks'][':pickId'].undo.$post({
      param: { chatId, pickId },
    }),
    PathPickNote,
  )
}

function readMilestoneWhy(projectId: string, milestoneId: string): Promise<MilestoneWhy> {
  return readChecked(
    agentClient.projects[':projectId'].milestones[':milestoneId'].why.$get({
      param: { projectId, milestoneId },
    }),
    MilestoneWhy,
  )
}

export {
  acceptDirection,
  decideDirectionGoal,
  dismissDirectionBanner,
  justPlanIt,
  readMilestoneWhy,
  retryDetailing,
  startDirectionPlan,
  undoPathPick,
}
