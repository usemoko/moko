import { useState } from 'react'

import { useAppNavigation } from '../../lib/navigation'
import { useWorkspace } from '../../lib/workspace'
import { Composer } from '../composer'
import { ModelChip } from '../model-chip'
import { useAgentAuthSnapshot } from '../use-agent-auth/snapshot'
import { TargetSelector } from './target-selector'

export function HomeComposer() {
  const auth = useAgentAuthSnapshot()
  const { createChat, projects } = useWorkspace()
  const navigation = useAppNavigation()
  const [draft, setDraft] = useState('')
  const [starting, setStarting] = useState(false)
  const [projectId, setProjectId] = useState<string | undefined>(undefined)
  const canUseProvider = auth.status === 'logged-in' && auth.selection != null

  const handleSubmit = (message: string): void => {
    setStarting(true)
    void createChat(projectId)
      .then((created) => navigation.chat(created.id, projectId, { message }))
      .finally(() => setStarting(false))
  }

  return (
    <Composer
      value={draft}
      onChange={setDraft}
      onSubmit={handleSubmit}
      placeholder="Ask a question or start a chat…"
      disabledReason={
        canUseProvider && !starting ? undefined : 'Connect an account to start chatting'
      }
      footerStart={
        <TargetSelector projects={projects} projectId={projectId} onSelect={setProjectId} />
      }
      footerEnd={<ModelChip />}
    />
  )
}
