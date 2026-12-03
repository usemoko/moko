import type { ReasoningLevel } from '@moko/agent-contract'
import { useRef, useState } from 'react'

import { useAppNavigation } from '../../lib/navigation'
import { useWorkspace } from '../../lib/workspace'
import { DockComposer } from '../dock-composer'
import { InlineError } from '../inline-error'
import { useAgentAuthSnapshot } from '../use-agent-auth/snapshot'
import { TargetSelector } from './target-selector'

export function HomeComposer() {
  const auth = useAgentAuthSnapshot()
  const { createChat, projects } = useWorkspace()
  const navigation = useAppNavigation()
  const [draft, setDraft] = useState('')
  const [sourceIds, setSourceIds] = useState<string[]>([])
  const [starting, setStarting] = useState(false)
  const startingRef = useRef(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const [projectId, setProjectId] = useState<string | undefined>(undefined)
  const canUseProvider = auth.status === 'logged-in' && auth.selection != null

  const handleSubmit = (message: string, reasoning?: ReasoningLevel): void => {
    if (startingRef.current) return
    startingRef.current = true
    setStarting(true)
    setError(undefined)
    void createChat(projectId)
      .then((created) =>
        navigation.chat(
          created.id,
          projectId,
          {},
          {
            chatId: created.id,
            text: message,
            sourceIds,
            reasoning,
          },
        ),
      )
      .catch((caught: unknown) =>
        setError(caught instanceof Error ? caught.message : 'Could not start the chat.'),
      )
      .finally(() => {
        startingRef.current = false
        setStarting(false)
      })
  }

  return (
    <div className="flex flex-col gap-2">
      {error && <InlineError message={error} />}
      <DockComposer
        value={draft}
        onChange={setDraft}
        onSubmit={handleSubmit}
        disabledReason={disabledReason(starting, canUseProvider, auth.status === 'logged-in')}
        projectId={projectId}
        sourceSelection={{ ids: sourceIds, setIds: setSourceIds }}
        commands={
          projectId
            ? [
                {
                  name: 'sources',
                  description: 'Open the Project’s Sources screen.',
                  run: () => void navigation.sources(projectId),
                },
              ]
            : []
        }
        footerStart={
          <TargetSelector
            projects={projects}
            projectId={projectId}
            onSelect={(id) => {
              setProjectId(id)
              setSourceIds([])
            }}
          />
        }
      />
    </div>
  )
}

function disabledReason(starting: boolean, canUseProvider: boolean, loggedIn: boolean) {
  if (starting) return 'Starting chat…'
  if (canUseProvider) return undefined
  return loggedIn ? 'Choose a model to continue' : 'Connect an account to start chatting'
}
