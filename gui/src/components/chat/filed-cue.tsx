import type { ChatFiledPayload } from '@moko/agent-contract'
import { Button } from '@moko/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@moko/ui/components/dropdown-menu'
import { FolderInput } from 'lucide-react'

import { useAppNavigation } from '../../lib/navigation'
import { useWorkspace } from '../../lib/workspace'
import { TeachingCue } from './teaching-cue'

export function FiledCue({ filing }: { filing: ChatFiledPayload }) {
  const workspace = useWorkspace()
  const navigation = useAppNavigation()
  const others = workspace.projects.filter((project) => project.id !== filing.projectId)

  const undo = async (): Promise<void> => {
    await workspace.moveChat(filing.chatId, filing.previousProjectId)
    if (filing.createdProject) await workspace.deleteProject(filing.projectId)
    workspace.setFiling(undefined)
    void navigation.chat(filing.chatId, filing.previousProjectId ?? undefined)
  }

  const moveTo = async (projectId: string | null): Promise<void> => {
    await workspace.moveChat(filing.chatId, projectId)
    const createdIsEmpty = !workspace.chats.some(
      (chat) => chat.projectId === filing.projectId && chat.id !== filing.chatId,
    )
    if (filing.createdProject && createdIsEmpty) await workspace.deleteProject(filing.projectId)
    const project = workspace.projects.find((candidate) => candidate.id === projectId)
    workspace.setFiling(
      project === undefined
        ? undefined
        : { ...filing, projectId: project.id, projectTitle: project.title, createdProject: false },
    )
    void navigation.chat(filing.chatId, projectId ?? undefined)
  }

  return (
    <TeachingCue
      role="status"
      label="Filed"
      icon={<FolderInput size={14} strokeWidth={1.5} aria-hidden="true" />}
      undo={undo}
    >
      <span>
        {filing.createdProject ? 'Moved chat to new project: ' : 'Moved chat to project: '}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                type="button"
                variant="link"
                className="h-auto p-0 text-meta font-medium"
                aria-label={`Change project, currently ${filing.projectTitle}`}
              />
            }
          >
            {filing.projectTitle}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {others.map((project) => (
              <DropdownMenuItem key={project.id} onClick={() => void moveTo(project.id)}>
                {project.title}
              </DropdownMenuItem>
            ))}
            {others.length > 0 ? <DropdownMenuSeparator /> : undefined}
            <DropdownMenuItem onClick={() => void moveTo(null)}>Standalone chat</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </span>
    </TeachingCue>
  )
}
