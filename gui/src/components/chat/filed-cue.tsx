import type { ChatFiledPayload } from '@moko/agent-contract'
import { FolderInput } from 'lucide-react'

import { useAppNavigation } from '../../lib/navigation'
import { useWorkspace } from '../../lib/workspace'
import { TeachingCue } from './teaching-cue'

export function FiledCue({ filing }: { filing: ChatFiledPayload & { undone?: boolean } }) {
  const workspace = useWorkspace()
  const navigation = useAppNavigation()
  const undo = async (): Promise<void> => {
    await workspace.moveChat(filing.chatId, filing.previousProjectId)
    if (filing.createdProject) await workspace.deleteProject(filing.projectId)
    workspace.setFiling({ ...filing, undone: true })
    void navigation.chat(filing.chatId, filing.previousProjectId ?? undefined)
  }
  const verb = filing.createdProject ? 'Created Project' : 'Moved to'
  return (
    <TeachingCue
      role="status"
      label="Filed"
      icon={<FolderInput size={14} strokeWidth={1.5} aria-hidden="true" />}
      {...(filing.undone === true ? {} : { undo })}
    >
      <span>
        {verb} {filing.projectTitle}
        {filing.undone === true ? ' · Undone' : ''}
      </span>
    </TeachingCue>
  )
}
