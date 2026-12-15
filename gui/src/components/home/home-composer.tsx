import type { ChatAttachmentUpload, ReasoningLevel } from '@moko/agent-contract'
import { Button } from '@moko/ui/components/button'
import { MessageSquare, Target } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'

import type { PrepaintDraft } from '../../lib/home-prepaint'
import { riseItem, stagger, transition } from '../../lib/motion'
import { useAppNavigation } from '../../lib/navigation'
import { useWorkspace } from '../../lib/workspace'
import { DockComposer } from '../dock-composer'
import { InlineError } from '../inline-error'
import { useAgentAuthSnapshot } from '../use-agent-auth/snapshot'
import type { Suggestion } from './suggestions'
import { TargetSelector } from './target-selector'

function useCarriedDraft(carry: PrepaintDraft | undefined) {
  const [draft, setDraft] = useState(carry?.text ?? '')
  const inputRef = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const box = inputRef.current
    if (carry === undefined || box === null) return
    if (carry.focused) box.focus()
    box.setSelectionRange(carry.selectionStart, carry.selectionEnd)
  }, [carry])
  return { draft, setDraft, inputRef }
}

export function HomeComposer({
  suggestions = [],
  carry,
}: {
  suggestions?: Suggestion[]
  carry?: PrepaintDraft
}) {
  const auth = useAgentAuthSnapshot()
  const { createChat, projects } = useWorkspace()
  const navigation = useAppNavigation()
  const { draft, setDraft, inputRef } = useCarriedDraft(carry)
  const [lit, setLit] = useState({ hover: false, focus: false })
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
  }, [])
  const [sourceIds, setSourceIds] = useState<string[]>([])
  const [files, setFiles] = useState<ChatAttachmentUpload[]>([])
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
            files,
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
        typeToFocus
        inputRef={inputRef}
        value={draft}
        onChange={setDraft}
        onSubmit={handleSubmit}
        disabledReason={disabledReason(starting, canUseProvider, auth.status === 'logged-in')}
        projectId={projectId}
        sourceSelection={{ ids: sourceIds, setIds: setSourceIds }}
        files={{ items: files, change: setFiles }}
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
      <AnimatePresence>
        {suggestions.length > 0 && draft === '' ? (
          <motion.div
            key="suggestions"
            className="-mx-1 overflow-hidden px-1 pb-1"
            initial={mounted.current ? { height: 0, opacity: 0 } : false}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ height: transition.move, opacity: transition.fast }}
          >
            <motion.ul
              aria-label="Suggested prompts"
              className="grid gap-2 pt-2 sm:grid-cols-2"
              variants={stagger}
              initial="hidden"
              animate="shown"
              onHoverStart={() => setLit((lit) => ({ ...lit, hover: true }))}
              onHoverEnd={() => setLit((lit) => ({ ...lit, hover: false }))}
              onFocus={() => setLit((lit) => ({ ...lit, focus: true }))}
              onBlur={() => setLit((lit) => ({ ...lit, focus: false }))}
            >
              {suggestions.map((suggestion) => (
                <motion.li key={suggestion.prompt} variants={riseItem}>
                  <motion.div
                    animate={{ opacity: lit.hover || lit.focus ? 1 : 0.6 }}
                    transition={transition.base}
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
                  </motion.div>
                </motion.li>
              ))}
            </motion.ul>
          </motion.div>
        ) : undefined}
      </AnimatePresence>
    </div>
  )
}

function disabledReason(starting: boolean, canUseProvider: boolean, loggedIn: boolean) {
  if (starting) return 'Starting chat…'
  if (canUseProvider) return undefined
  return loggedIn ? 'Choose a model to continue' : 'Connect an account to start chatting'
}
