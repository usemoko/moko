import type {
  ChatFiledPayload,
  MarkAction,
  PathDecision,
  PathMarkRequest,
} from '@moko/agent-contract'
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'

import { getAgentAuthState } from './agent-auth/state'
import { CATALOG_SNAPSHOT_KEY } from './boot-markers'
import {
  createChat as createChatRequest,
  createProject as createProjectRequest,
  decidePathProposal,
  deleteChat as deleteChatRequest,
  deleteProject as deleteProjectRequest,
  listChats,
  listProjects,
  moveChat as moveChatRequest,
  setChatThread as setChatThreadRequest,
  setChatMilestone as setChatMilestoneRequest,
  updateProject as updateProjectRequest,
  updateDirection as updateDirectionRequest,
  switchToSimplePath as switchToSimplePathRequest,
  markPath as markPathRequest,
} from './chat'
import type { ChatDiscussionReference, ChatSummary, Project, ProjectPlan } from './chat'
import { isRecordList, readSnapshot, writeSnapshot } from './startup-snapshot'

export type FilingNotice = ChatFiledPayload

export interface ProjectDialogState {
  project: Project | null
  includeChat?: { id: string; title: string }
}

export interface WorkspaceValue {
  chats: ChatSummary[]
  projects: Project[]
  listError?: string
  catalogLoaded: boolean
  reload: () => Promise<void>
  discussion?: ChatDiscussionReference
  setDiscussion: (discussion?: ChatDiscussionReference) => void
  streamingChatId?: string
  setStreamingChatId: (chatId?: string) => void
  createChat: (projectId?: string, milestoneId?: string) => Promise<ChatSummary>
  deleteChat: (chatId: string) => Promise<void>
  moveChat: (chatId: string, projectId: string | null) => Promise<ChatSummary>
  setChatThread: (chatId: string, thread: string | null) => Promise<ChatSummary>
  setChatMilestone: (chatId: string, milestoneId: string | null) => Promise<ChatSummary>
  createProject: (plan: ProjectPlan, options?: { includeChatId?: string }) => Promise<Project>
  updateProject: (projectId: string, plan: ProjectPlan) => Promise<Project>
  deleteProject: (projectId: string) => Promise<void>
  decidePath: (projectId: string, proposalId: string, decision: PathDecision) => Promise<void>
  switchToSimplePath: (
    projectId: string,
    steps: { path?: string[]; nextStep?: string | null },
  ) => Promise<void>
  updateDirection: (projectId: string, graph: NonNullable<Project['graph']>) => Promise<void>
  markPath: (projectId: string, action: MarkAction, target: PathMarkRequest) => Promise<void>
  filing?: FilingNotice
  setFiling: (filing?: FilingNotice) => void
  projectDialog?: ProjectDialogState
  openProjectDialog: (project: Project | null, includeChat?: { id: string; title: string }) => void
  closeProjectDialog: () => void
}

const WorkspaceContext = createContext<WorkspaceValue | undefined>(undefined)

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

function coalesce(run: () => Promise<void>): () => Promise<void> {
  let inflight: Promise<void> | undefined
  let queued: Promise<void> | undefined
  const start = (): Promise<void> => {
    if (inflight === undefined) {
      inflight = run().finally(() => {
        inflight = undefined
      })
      return inflight
    }
    queued ??= inflight.then(() => {
      queued = undefined
      return start()
    })
    return queued
  }
  return start
}

interface CatalogSnapshot {
  chats: ChatSummary[]
  projects: Project[]
}

function isCatalogSnapshot(data: unknown): data is CatalogSnapshot {
  return (
    typeof data === 'object' &&
    data !== null &&
    'chats' in data &&
    'projects' in data &&
    isRecordList(data.chats) &&
    isRecordList(data.projects)
  )
}

function useCatalog() {
  const [snapshot] = useState(() => readSnapshot(CATALOG_SNAPSHOT_KEY, isCatalogSnapshot))
  const [chats, setChats] = useState<ChatSummary[]>(snapshot?.chats ?? [])
  const [projects, setProjects] = useState<Project[]>(snapshot?.projects ?? [])
  const [listError, setListError] = useState<string | undefined>(undefined)
  const [catalogLoaded, setCatalogLoaded] = useState(false)

  const reload = useMemo(
    () =>
      coalesce(async (): Promise<void> => {
        try {
          const [nextChats, nextProjects] = await Promise.all([listChats(), listProjects()])
          setChats(nextChats)
          setProjects(nextProjects)
          setListError(undefined)
          setCatalogLoaded(true)
          if (getAgentAuthState().status === 'logged-in') {
            writeSnapshot(CATALOG_SNAPSHOT_KEY, { chats: nextChats, projects: nextProjects })
          }
        } catch (err) {
          setListError(errorMessage(err))
        }
      }),
    [],
  )

  useEffect(() => {
    void reload()
  }, [reload])

  return { chats, projects, listError, catalogLoaded, reload }
}

function useCatalogActions(reload: () => Promise<void>) {
  const createChat = useCallback(
    async (projectId?: string, milestoneId?: string) => {
      const created = await createChatRequest(projectId, milestoneId)
      await reload()
      return created
    },
    [reload],
  )
  const deleteChat = useCallback(
    async (chatId: string) => {
      await deleteChatRequest(chatId)
      await reload()
    },
    [reload],
  )
  const createProject = useCallback(
    async (plan: ProjectPlan, options?: { includeChatId?: string }) => {
      const created = await createProjectRequest(plan, options)
      await reload()
      return created
    },
    [reload],
  )
  const updateProject = useCallback(
    async (projectId: string, plan: ProjectPlan) => {
      const updated = await updateProjectRequest(projectId, plan)
      await reload()
      return updated
    },
    [reload],
  )
  const deleteProject = useCallback(
    async (projectId: string) => {
      await deleteProjectRequest(projectId)
      await reload()
    },
    [reload],
  )
  const moveChat = useCallback(
    async (chatId: string, projectId: string | null) => {
      const moved = await moveChatRequest(chatId, projectId)
      await reload()
      return moved
    },
    [reload],
  )
  const setChatThread = useCallback(
    async (chatId: string, thread: string | null) => {
      const updated = await setChatThreadRequest(chatId, thread)
      await reload()
      return updated
    },
    [reload],
  )
  const setChatMilestone = useCallback(
    async (chatId: string, milestoneId: string | null) => {
      const updated = await setChatMilestoneRequest(chatId, milestoneId)
      await reload()
      return updated
    },
    [reload],
  )
  const decidePath = useCallback(
    async (projectId: string, proposalId: string, decision: PathDecision) => {
      await decidePathProposal(projectId, proposalId, decision)
      await reload()
    },
    [reload],
  )
  const switchToSimplePath = useCallback(
    async (projectId: string, steps: { path?: string[]; nextStep?: string | null }) => {
      await switchToSimplePathRequest(projectId, steps)
      await reload()
    },
    [reload],
  )
  const updateDirection = useCallback(
    async (projectId: string, graph: NonNullable<Project['graph']>) => {
      await updateDirectionRequest(projectId, graph)
      await reload()
    },
    [reload],
  )
  const markPath = useCallback(
    async (projectId: string, action: MarkAction, target: PathMarkRequest) => {
      await markPathRequest(projectId, action, target)
      await reload()
    },
    [reload],
  )
  return {
    createChat,
    deleteChat,
    moveChat,
    setChatThread,
    setChatMilestone,
    createProject,
    updateProject,
    deleteProject,
    decidePath,
    switchToSimplePath,
    updateDirection,
    markPath,
  }
}

function useProjectDialogState() {
  const [projectDialog, setProjectDialog] = useState<ProjectDialogState | undefined>(undefined)
  const openProjectDialog = useCallback(
    (project: Project | null, includeChat?: { id: string; title: string }) => {
      setProjectDialog({ project, ...(includeChat === undefined ? {} : { includeChat }) })
    },
    [],
  )
  const closeProjectDialog = useCallback(() => setProjectDialog(undefined), [])
  return { projectDialog, openProjectDialog, closeProjectDialog }
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const catalog = useCatalog()
  const actions = useCatalogActions(catalog.reload)
  const dialog = useProjectDialogState()
  const [discussion, setDiscussion] = useState<ChatDiscussionReference | undefined>(undefined)
  const [streamingChatId, setStreamingChatId] = useState<string | undefined>(undefined)
  const [filing, setFiling] = useState<FilingNotice | undefined>(undefined)

  const value = useMemo<WorkspaceValue>(
    () => ({
      ...catalog,
      ...actions,
      ...dialog,
      discussion,
      setDiscussion,
      streamingChatId,
      setStreamingChatId,
      ...(filing === undefined ? {} : { filing }),
      setFiling,
    }),
    [catalog, actions, dialog, discussion, streamingChatId, filing],
  )

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>
}

export function useWorkspace(): WorkspaceValue {
  const value = useContext(WorkspaceContext)
  if (value === undefined) {
    throw new Error('useWorkspace must be used inside WorkspaceProvider')
  }
  return value
}
