import { Button } from '@moko/ui/components/button'
import { useParams } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { useState } from 'react'

import { isSelectedAccount, runGroundingConfirm } from '../components/chat/grounding'
import { usePracticeProblem } from '../components/chat/use-practice-problem'
import { DeleteConfirm } from '../components/delete-confirm'
import type { DeleteTarget } from '../components/delete-confirm'
import { runProjectFocusRefresh } from '../components/focus-recap-lib'
import {
  DirectionBanner,
  offersDirection,
  useSetDirection,
} from '../components/focus/direction-banner'
import type { SetDirection } from '../components/focus/direction-banner'
import { NewThreadOffer } from '../components/focus/new-thread-offer'
import { PracticeBanner } from '../components/focus/practice-banner'
import { ProjectChats } from '../components/focus/project-chats'
import { ProjectHeaderActions } from '../components/focus/project-header-actions'
import { ProjectIndependence } from '../components/focus/project-independence'
import { ProjectPath } from '../components/focus/project-path'
import { returnRequest } from '../components/focus/return-offers'
import { ThreadSections } from '../components/focus/thread-sections'
import { useStepLaunch } from '../components/focus/use-step-launch'
import { lastActive } from '../components/home/activity-label'
import { InlineError } from '../components/inline-error'
import { TeachingPolicyPanel } from '../components/policy/teaching-policy-panel'
import { ProjectFocusRecap } from '../components/project-focus-recap'
import { ProjectReuseDecision } from '../components/project-reuse-decision'
import { ScreenHeader } from '../components/screen-header'
import { ShellSlot } from '../components/shell-slots'
import type { ProjectFocusReuseConfirmation } from '../components/use-project-focus-recap'
import { getAgentAuthState } from '../lib/agent-auth'
import type { ChatDiscussionReference, Project } from '../lib/chat'
import { useAppNavigation } from '../lib/navigation'
import { useWorkspace } from '../lib/workspace'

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

function useDeleteProject(projectId: string | undefined) {
  const { deleteProject } = useWorkspace()
  const navigation = useAppNavigation()
  const [target, setTarget] = useState<DeleteTarget | undefined>(undefined)
  const handleCancel = (): void => setTarget(undefined)
  const handleConfirm = (confirmed: DeleteTarget): void => {
    setTarget(undefined)
    void deleteProject(confirmed.id).then(() => {
      if (confirmed.id === projectId) void navigation.home()
    })
  }
  return { target, setTarget, handleCancel, handleConfirm }
}

function ProjectScreen() {
  const { projectId } = useParams({ strict: false })
  const { projects } = useWorkspace()
  const project = projects.find((candidate) => candidate.id === projectId)
  const remove = useDeleteProject(projectId)
  const direction = useSetDirection(projectId ?? '')
  const [policyOpen, setPolicyOpen] = useState(false)

  if (projectId === undefined) {
    return
  }

  return (
    <>
      <ProjectHeader
        project={project}
        projectId={projectId}
        direction={direction}
        onDelete={remove.setTarget}
        onPolicy={() => setPolicyOpen(true)}
      />
      <ProjectBody projectId={projectId} project={project} direction={direction} />
      <DeleteConfirm
        target={remove.target}
        onCancel={remove.handleCancel}
        onConfirm={remove.handleConfirm}
      />
      <ShellSlot name="panel">
        <TeachingPolicyPanel
          scope={{ kind: 'project', projectId }}
          {...(project === undefined ? {} : { project })}
          open={policyOpen}
          onClose={() => setPolicyOpen(false)}
        />
      </ShellSlot>
    </>
  )
}

function ProjectHeader({
  project,
  projectId,
  direction,
  onDelete,
  onPolicy,
}: {
  project: Project | undefined
  projectId: string
  direction: SetDirection
  onDelete: (target: DeleteTarget) => void
  onPolicy: () => void
}) {
  const navigation = useAppNavigation()
  const { openProjectDialog } = useWorkspace()
  const title = project?.title ?? 'Project'
  const handleSources = (): void => void navigation.sources(projectId)
  const handleEditGoal = (): void => {
    if (project) openProjectDialog(project)
  }
  const handleDelete = (): void => onDelete({ kind: 'project', id: projectId, title })
  return (
    <ScreenHeader
      title={title}
      actions={
        <ProjectHeaderActions
          onSources={handleSources}
          onPolicy={onPolicy}
          onEditGoal={handleEditGoal}
          onDelete={handleDelete}
          {...(project === undefined
            ? {}
            : offersDirection(project)
              ? { onSetDirection: direction.start }
              : project.graph === undefined
                ? {}
                : { onSetDirection: direction.start, setDirectionLabel: 'Set a new direction' })}
        />
      }
    />
  )
}

function ProjectBody({
  projectId,
  project,
  direction,
}: {
  projectId: string
  project: Project | undefined
  direction: SetDirection
}) {
  const navigation = useAppNavigation()
  const { chats, setDiscussion, createChat, openProjectDialog } = useWorkspace()
  const projectChats = chats.filter((chat) => chat.projectId === projectId)
  const projectChat = projectChats[0]
  const { problem } = usePracticeProblem(projectChat?.id)
  const reuse = useReuseFlow(projectId)
  const launch = useStepLaunch(projectId)
  const blocked = problem?.status === 'active'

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
  const handleReturnOffer = async (tag: string): Promise<void> => {
    const chatId = projectChat?.id ?? (await createChat(projectId)).id
    void navigation.chat(chatId, projectId, { message: returnRequest(tag) })
  }
  const handleReturn = (): void => {
    if (projectChat) void navigation.practice(projectChat.id, projectId)
  }
  const handleOpenChat = (chatId: string): void => void navigation.chat(chatId, projectId)
  const handleNewChat = (): void => void createChat(projectId).then((c) => handleOpenChat(c.id))
  const handleEditGoal = (): void => {
    if (project) openProjectDialog(project)
  }

  const latest = [...projectChats].sort((a, b) => lastActive(b) - lastActive(a))[0]
  const handleContinue = (): void => {
    if (project?.graph === undefined) {
      if (latest) handleOpenChat(latest.id)
      return
    }
    const target = project.continueTarget
    if (target === undefined) return
    if (target.kind === 'chat') {
      void launch.openMilestoneChat(target.milestoneId, target.chatId)
      return
    }
    const step = project.graph.milestones
      .find((item) => item.id === target.milestoneId)
      ?.steps?.find((item) => item.id === target.stepId)
    if (step !== undefined) void launch.launchStep(target.milestoneId, step, target.chatId)
  }
  const hasContinue =
    project?.graph === undefined ? latest !== undefined : project.continueTarget !== undefined

  return (
    <>
      <section aria-label="Project" className="flex flex-col items-start gap-3">
        <p className="text-display text-balance">{project?.title ?? 'Project'}</p>
        {project?.goal.trim() ? (
          <p className="text-body text-muted-foreground">{project.goal}</p>
        ) : project ? (
          <Button type="button" variant="link" className="h-auto p-0" onClick={handleEditGoal}>
            Add a goal
          </Button>
        ) : undefined}
        <div className="flex flex-wrap gap-2 pt-1">
          {hasContinue ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={launch.busy}
              aria-busy={launch.busy}
              onClick={handleContinue}
            >
              Continue
            </Button>
          ) : undefined}
          <Button
            type="button"
            size="sm"
            variant={hasContinue ? 'ghost' : 'secondary'}
            onClick={handleNewChat}
          >
            <Plus aria-hidden="true" />
            New chat
          </Button>
        </div>
      </section>
      {project ? <DirectionBanner project={project} direction={direction} /> : undefined}
      {direction.error ? <InlineError message={direction.error} /> : undefined}
      {project ? <NewThreadOffer project={project} chats={projectChats} /> : undefined}
      {project ? <ThreadSections project={project} chats={projectChats} /> : undefined}
      {project ? <ProjectPath project={project} onEdit={handleEditGoal} /> : undefined}
      {blocked ? <PracticeBanner onReturn={handleReturn} /> : undefined}
      {launch.error ? <InlineError message={launch.error} /> : undefined}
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
          onDiscussClaim={(payload) => void handleDiscuss(payload)}
          onReuseConfirmation={reuse.setPrompt}
          onResume={handleResume}
          onPractice={() => void handlePractice()}
          onReturn={(tag) => void handleReturnOffer(tag)}
          blockedByPractice={blocked}
        />
      )}
      <ProjectIndependence projectId={projectId} />
      <ProjectChats project={project} chats={projectChats} onOpen={handleOpenChat} />
    </>
  )
}

export { ProjectScreen }
