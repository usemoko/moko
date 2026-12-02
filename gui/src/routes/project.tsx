import { createRoute, useParams } from '@tanstack/react-router'
import { useState } from 'react'

import { isSelectedAccount, runGroundingConfirm } from '../components/chat/grounding'
import { usePracticeProblem } from '../components/chat/use-practice-problem'
import { runProjectFocusRefresh } from '../components/focus-recap-lib'
import { InlineError } from '../components/inline-error'
import { ProjectFocusRecap } from '../components/project-focus-recap'
import { ProjectReuseDecision } from '../components/project-reuse-decision'
import { ScreenHeader } from '../components/screen-header'
import type { ProjectFocusReuseConfirmation } from '../components/use-project-focus-recap'
import { getAgentAuthState } from '../lib/agent-auth'
import type { ChatDiscussionReference } from '../lib/chat'
import { useAppNavigation } from '../lib/navigation'
import { useWorkspace } from '../lib/workspace'
import { Route as appRoute } from './app-layout'

function useReuseFlow(projectId: string) {
  const [prompt, setPrompt] = useState<ProjectFocusReuseConfirmation | undefined>(undefined)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const [recapKey, setRecapKey] = useState(0)

  const handleConfirm = (): void => {
    if (prompt === undefined || confirming || !isSelectedAccount(getAgentAuthState(), prompt)) {
      return
    }
    setConfirming(true)
    setError(undefined)
    void runGroundingConfirm({
      payload: prompt,
      isStale: () => false,
      proceed: async (stillCurrent) => {
        const next = await runProjectFocusRefresh(projectId)
        if (!stillCurrent()) {
          return
        }
        setPrompt(next)
        if (next === undefined) {
          setRecapKey((key) => key + 1)
        }
      },
      onError: setError,
    }).finally(() => setConfirming(false))
  }
  const handleCancel = (): void => {
    setPrompt(undefined)
    setError(undefined)
    setRecapKey((key) => key + 1)
  }
  return { prompt, setPrompt, confirming, error, recapKey, handleConfirm, handleCancel }
}

function ProjectScreen() {
  const { projectId } = useParams({ strict: false })
  const navigation = useAppNavigation()
  const { projects, chats, setDiscussion, createChat } = useWorkspace()
  const project = projects.find((candidate) => candidate.id === projectId)
  const projectChat = chats.find((chat) => chat.projectId === projectId)
  const { problem } = usePracticeProblem(projectChat?.id)
  const reuse = useReuseFlow(projectId ?? '')
  const blocked = problem?.status === 'active'

  if (projectId === undefined) {
    return
  }

  const handleDiscuss = async (payload: ChatDiscussionReference): Promise<void> => {
    const chatId = projectChat?.id ?? (await createChat(projectId)).id
    setDiscussion(payload)
    void navigation.chat(chatId, projectId)
  }
  const handleResume = (chatId: string): void => void navigation.chat(chatId, projectId)
  const handlePractice = async (): Promise<void> => {
    const chatId = projectChat?.id ?? (await createChat(projectId)).id
    void navigation.chat(chatId, projectId, { start: 'practice' })
  }

  return (
    <>
      <ScreenHeader title={project?.title ?? 'Project'} />
      {reuse.error ? <InlineError message={reuse.error} /> : undefined}
      {reuse.prompt ? (
        <ProjectReuseDecision
          payload={reuse.prompt}
          confirming={reuse.confirming}
          onConfirm={reuse.handleConfirm}
          onCancel={reuse.handleCancel}
        />
      ) : (
        <ProjectFocusRecap
          key={`${projectId}:${reuse.recapKey}`}
          projectId={projectId}
          onDiscussClaim={blocked ? undefined : (payload) => void handleDiscuss(payload)}
          onReuseConfirmation={blocked ? undefined : reuse.setPrompt}
          onResume={blocked ? undefined : handleResume}
          onPractice={blocked ? undefined : () => void handlePractice()}
          blockedByPractice={blocked}
        />
      )}
      {blocked ? (
        <p className="text-meta">
          Leave the problem to save your draft before discussing claims or refreshing Focus.
        </p>
      ) : undefined}
    </>
  )
}

export const Route = createRoute({
  getParentRoute: () => appRoute,
  path: '/p/$projectId',
  component: ProjectScreen,
})

export { ProjectScreen }
