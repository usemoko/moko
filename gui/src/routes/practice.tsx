import { createRoute, useNavigate, useParams } from '@tanstack/react-router'
import { useCallback, useState } from 'react'

import { usePracticeProblem } from '../components/chat/use-practice-problem'
import { InlineError } from '../components/inline-error'
import { PracticeFocus } from '../components/practice-focus'
import { usePracticeTestRuns } from '../components/practice/use-practice-test-runs'
import { useSidebarCollapse } from '../components/practice/use-sidebar-collapse'
import { useAgentAuthSnapshot } from '../components/use-agent-auth/snapshot'
import { applyPracticeAction } from '../lib/chat'
import type { PracticeAction } from '../lib/chat'
import { useAppNavigation } from '../lib/navigation'
import { useWorkspace } from '../lib/workspace'
import { Route as appRoute } from './app-layout'

function usePracticeChatId(): { chatId?: string; projectId?: string } {
  const params = useParams({ strict: false })
  const { chats } = useWorkspace()
  const projectChat =
    params.projectId === undefined
      ? undefined
      : chats.find((chat) => chat.projectId === params.projectId)
  const chatId = params.chatId ?? projectChat?.id
  return {
    ...(chatId === undefined ? {} : { chatId }),
    ...(params.projectId === undefined ? {} : { projectId: params.projectId }),
  }
}

function PracticeScreen() {
  const auth = useAgentAuthSnapshot()
  const navigation = useAppNavigation()
  const { createChat } = useWorkspace()
  const { chatId, projectId } = usePracticeChatId()
  const { problem, setProblem, error, loaded } = usePracticeProblem(chatId)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | undefined>(undefined)
  useSidebarCollapse()
  const navigate = useNavigate()
  const showError = useCallback((message: string) => setActionError(message), [])
  const testRuns = usePracticeTestRuns({
    chatId,
    problem,
    setProblem,
    onError: showError,
    onSetup: () => void navigate({ to: '/settings', search: { tab: 'execution' } }),
    onFeedback: (problemId) => {
      if (chatId !== undefined)
        void navigation.chat(chatId, projectId, { start: 'feedback', problemId })
    },
  })
  const canUseProvider = auth.status === 'logged-in' && auth.selection != null

  const handleBack = (): void => {
    void (projectId === undefined && chatId !== undefined
      ? navigation.chat(chatId)
      : projectId !== undefined
        ? navigation.project(projectId)
        : navigation.home())
  }

  const handleStart = (): void => {
    if (busy || !canUseProvider) {
      return
    }
    if (chatId !== undefined) {
      void navigation.chat(chatId, projectId, { start: 'practice' })
      return
    }
    if (projectId === undefined) {
      return
    }
    setBusy(true)
    setActionError(undefined)
    void createChat(projectId)
      .then((created) => navigation.chat(created.id, projectId, { start: 'practice' }))
      .catch((err: unknown) => setActionError(err instanceof Error ? err.message : String(err)))
      .finally(() => setBusy(false))
  }

  const handleAction = async (
    problemId: string,
    action: PracticeAction,
    options?: { silent?: boolean },
  ): Promise<void> => {
    if (chatId === undefined || busy) {
      return
    }
    if (options?.silent) {
      await applyPracticeAction(chatId, problemId, action)
      return
    }
    setBusy(true)
    setActionError(undefined)
    try {
      const next = await applyPracticeAction(chatId, problemId, action)
      setProblem(next)
      if (action.action === 'leave' || action.action === 'save-draft') {
        handleBack()
      } else if (action.action === 'submit' && next.tests !== undefined) {
        void testRuns.run(problemId)
      } else if (action.action === 'submit') {
        void navigation.chat(chatId, projectId, { start: 'feedback', problemId })
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {error ? <InlineError message={error} /> : undefined}
      {actionError ? <InlineError message={actionError} /> : undefined}
      {loaded ? (
        <PracticeFocus
          key={problem?.id ?? 'none'}
          problem={problem}
          busy={busy}
          crumbs={[{ label: projectId === undefined ? 'Chat' : 'Project', onClick: handleBack }]}
          onStart={handleStart}
          onAction={handleAction}
          onBack={handleBack}
          {...(testRuns.controls !== undefined ? { testRuns: testRuns.controls } : {})}
        />
      ) : undefined}
    </>
  )
}

export const Route = createRoute({
  getParentRoute: () => appRoute,
  path: '/chat/$chatId/practice',
  component: PracticeScreen,
})

export const ProjectPracticeRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/p/$projectId/practice',
  component: PracticeScreen,
})

export { PracticeScreen }
