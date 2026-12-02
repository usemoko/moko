import { draftProject } from '../lib/chat'
import type { ProjectDraftRequest, ProjectPlan } from '../lib/chat'
import { useAppNavigation } from '../lib/navigation'
import { useWorkspace } from '../lib/workspace'
import { ProjectDialog } from './project-dialog'

export function WorkspaceProjectDialog() {
  const workspace = useWorkspace()
  const navigation = useAppNavigation()
  const dialog = workspace.projectDialog
  if (dialog === undefined) {
    return
  }

  const handleDraft = (input: ProjectDraftRequest) => draftProject(input)

  const handleSave = async (
    plan: ProjectPlan,
    options?: { includeChatId?: string },
  ): Promise<void> => {
    if (dialog.project === null) {
      const created = await workspace.createProject(plan, options)
      if (options?.includeChatId !== undefined) {
        workspace.setDiscussion(undefined)
        void navigation.chat(options.includeChatId, created.id)
      }
    } else {
      await workspace.updateProject(dialog.project.id, plan)
    }
    workspace.closeProjectDialog()
  }

  return (
    <ProjectDialog
      project={dialog.project ?? undefined}
      includeFromChat={dialog.project === null ? dialog.includeChat : undefined}
      onClose={workspace.closeProjectDialog}
      onDraft={handleDraft}
      onSave={handleSave}
    />
  )
}
