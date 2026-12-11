import type { ReasoningLevel } from '@moko/agent-contract'
import { Button } from '@moko/ui/components/button'
import { MessageSquare, Target } from 'lucide-react'
import type { CSSProperties } from 'react'
import { useRef, useState } from 'react'

import { useAppNavigation } from '../../lib/navigation'
import { useWorkspace } from '../../lib/workspace'
import { DockComposer } from '../dock-composer'
import { InlineError } from '../inline-error'
import { useAgentAuthSnapshot } from '../use-agent-auth/snapshot'
import { TargetSelector } from './target-selector'

export interface Suggestion {
  kind: 'goal' | 'question'
  prompt: string
}

export function HomeComposer({ suggestions = [] }: { suggestions?: Suggestion[] }) {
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
      {suggestions.length > 0 && draft === '' ? (
        <ul
          aria-label="Suggested prompts"
          className="grid gap-2 pt-2 opacity-60 transition-opacity duration-(--duration-base) ease-(--ease-out) focus-within:opacity-100 hover:opacity-100 sm:grid-cols-2"
        >
          {suggestions.map((suggestion, index) => (
            <li
              key={suggestion.prompt}
              className="home-rise"
              style={{ '--i': index + 2 } as CSSProperties}
            >
              <Button
                type="button"
                variant="outline"
                className="h-auto w-full justify-start gap-2.5 bg-card px-3 py-2.5 text-start font-normal text-foreground hover:bg-muted dark:bg-card dark:hover:bg-muted [&_svg]:text-muted-foreground"
                onClick={() => setDraft(suggestion.prompt)}
              >
                {suggestion.kind === 'goal' ? (
                  <Target strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <MessageSquare strokeWidth={1.5} aria-hidden="true" />
                )}
                <span className="truncate text-ui font-normal">{suggestion.prompt}</span>
              </Button>
            </li>
          ))}
        </ul>
      ) : undefined}
    </div>
  )
}

function disabledReason(starting: boolean, canUseProvider: boolean, loggedIn: boolean) {
  if (starting) return 'Starting chat…'
  if (canUseProvider) return undefined
  return loggedIn ? 'Choose a model to continue' : 'Connect an account to start chatting'
}
