import type { ChatSummary, PathStep } from '@moko/agent-contract'
import { useEffect, useState } from 'react'

import { useAppNavigation } from '../../lib/navigation'
import { getProjectRepo } from '../../lib/project-repo'
import { useWorkspace } from '../../lib/workspace'
import { lastActive } from '../home/activity-label'

const PLANNING_CHAT_TITLE = 'Setting a direction'

const STEP_KIND_NOUNS: Record<PathStep['kind'], string> = {
  practice: 'Practice',
  read: 'Read',
  build: 'Build',
  design: 'Design',
}

function stepLaunchMessage(step: PathStep, inRepo: boolean): string {
  const files = inRepo && step.repo !== undefined ? ` (in ${step.repo.files.join(', ')})` : ''
  return `Let's work on this ${STEP_KIND_NOUNS[step.kind]} step: ${step.text}${files}`
}

function useHasFolder(projectId: string): boolean {
  const [attached, setAttached] = useState(false)
  useEffect(() => {
    let live = true
    getProjectRepo(projectId)
      .then((repo) => {
        if (live) setAttached(repo !== null)
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [projectId])
  return attached
}

function latestOrdinaryChat(chats: readonly ChatSummary[], projectId: string) {
  return chats
    .filter((chat) => chat.projectId === projectId && chat.title.trim() !== PLANNING_CHAT_TITLE)
    .sort((a, b) => lastActive(b) - lastActive(a))[0]
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function useStepLaunch(projectId: string) {
  const navigation = useAppNavigation()
  const { chats, createChat, setChatMilestone } = useWorkspace()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const inRepo = useHasFolder(projectId)

  const run = async (action: () => Promise<void>): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError(undefined)
    try {
      await action()
    } catch (reason) {
      setError(messageOf(reason))
    } finally {
      setBusy(false)
    }
  }

  const launchStep = (milestoneId: string, step: PathStep, chatId?: string): Promise<void> =>
    run(async () => {
      const known =
        chatId === undefined
          ? latestOrdinaryChat(chats, projectId)
          : chats.find((chat) => chat.id === chatId)
      const chat = known ?? (await createChat(projectId, milestoneId))
      if (chat.milestoneId !== milestoneId) await setChatMilestone(chat.id, milestoneId)
      void navigation.chat(chat.id, projectId, { message: stepLaunchMessage(step, inRepo) })
    })

  const tryProblem = (milestone: { id: string; outcome: string }, tag: string): Promise<void> =>
    run(async () => {
      const chat =
        latestOrdinaryChat(chats, projectId) ?? (await createChat(projectId, milestone.id))
      if (chat.milestoneId !== milestone.id) await setChatMilestone(chat.id, milestone.id)
      void navigation.chat(chat.id, projectId, {
        message: `I moved on from "${milestone.outcome}" without showing ${tag}. Can you give me one problem on it?`,
      })
    })

  const openMilestoneChat = (milestoneId: string, chatId?: string): Promise<void> =>
    run(async () => {
      const id = chatId ?? (await createChat(projectId, milestoneId)).id
      void navigation.chat(id, projectId)
    })

  return { busy, error, inRepo, launchStep, openMilestoneChat, tryProblem }
}

export { latestOrdinaryChat, useStepLaunch }
