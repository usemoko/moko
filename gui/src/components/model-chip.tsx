import { Button } from '@moko/ui/components/button'
import { Popover, PopoverContent, PopoverTrigger } from '@moko/ui/components/popover'
import { ChevronDown } from 'lucide-react'
import { useEffect, useImperativeHandle, useRef, useState } from 'react'
import type { ComponentProps, Ref } from 'react'

import { refreshAgentModels } from '../lib/agent-auth'
import type { AgentAuthState } from '../lib/agent-auth'
import { applySelection, modelsForAccount } from '../lib/picker/selection'
import { ModelMenu, reasoningLabels } from './model-chip/model-menu'
import type { ModelMatch } from './model-chip/model-menu'
import { useAgentAuthSnapshot } from './use-agent-auth/snapshot'

import './model-chip.css'

export interface ModelChipHandle {
  open: () => void
}

type OpenChange = NonNullable<ComponentProps<typeof Popover>['onOpenChange']>

export function selectedModel(auth: AgentAuthState) {
  const selection = auth.selection
  if (!selection) return undefined

  const account = auth.accounts.find((candidate) => candidate.key === selection.account)
  return modelsForAccount(auth.models, selection.provider, account).find(
    (candidate) => candidate.id === selection.model,
  )
}

function useModelPopup(ref: Ref<ModelChipHandle> | undefined) {
  const [open, setOpen] = useState(false)
  const [pointerTransition, setPointerTransition] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const returnFocus = useRef<HTMLTextAreaElement | undefined>(undefined)
  const outsidePress = useRef(false)
  useImperativeHandle(
    ref,
    () => ({
      open() {
        const active = document.activeElement
        returnFocus.current = active instanceof HTMLTextAreaElement ? active : undefined
        outsidePress.current = false
        setPointerTransition(false)
        setOpen(true)
      },
    }),
    [],
  )
  useEffect(() => {
    if (open) void refreshAgentModels()
  }, [open])

  const handleOpenChange: OpenChange = (next, { reason, event }) => {
    outsidePress.current = reason === 'outside-press'
    if (next) returnFocus.current = undefined
    setPointerTransition(
      outsidePress.current ||
        (reason === 'trigger-press' && event instanceof MouseEvent && event.detail > 0),
    )
    setOpen(next)
  }
  const close = (pointer: boolean): void => {
    setPointerTransition(pointer)
    setOpen(false)
  }
  const finalFocus = (): HTMLElement | boolean =>
    outsidePress.current ? false : (returnFocus.current ?? true)

  return { open, pointerTransition, searchRef, handleOpenChange, close, finalFocus }
}

function ModelTrigger({
  label,
  reasoning,
  showChevron,
}: {
  label: string
  reasoning?: ReasoningLevel
  showChevron: boolean
}) {
  return (
    <PopoverTrigger
      render={
        <Button
          variant="ghost"
          size="sm"
          className="min-w-0 max-w-full shrink"
          aria-label={
            reasoning
              ? `Model: ${label}, ${reasoningLabels[reasoning]} reasoning`
              : `Model: ${label}`
          }
        />
      }
    >
      <span className="min-w-0 truncate text-ui" title={label}>
        {label}
      </span>
      {reasoning && (
        <span className="hidden shrink-0 text-ui text-muted-foreground sm:inline">
          {reasoningLabels[reasoning]}
        </span>
      )}
      {showChevron && (
        <ChevronDown
          className="shrink-0 text-muted-foreground"
          size={14}
          strokeWidth={1.5}
          aria-hidden="true"
        />
      )}
    </PopoverTrigger>
  )
}

export function ModelChip({
  ref,
  reasoning,
  showChevron = true,
  onReasoningChange,
}: {
  ref?: Ref<ModelChipHandle>
  reasoning?: ReasoningLevel
  showChevron?: boolean
  onReasoningChange?: (level?: ReasoningLevel) => void
}) {
  const auth = useAgentAuthSnapshot()
  const popup = useModelPopup(ref)
  const [error, setError] = useState('')
  const choosing = useRef(false)
  if (auth.status !== 'logged-in') return null
  const model = selectedModel(auth)
  const levels = model?.reasoningLevels ?? []
  const level = reasoning && levels.includes(reasoning) ? reasoning : undefined

  const choose = (match: ModelMatch, pointer: boolean): void => {
    if (choosing.current) return
    choosing.current = true
    void applySelection(
      { provider: match.account.provider, account: match.account.key, model: match.model.id },
      (message) => {
        choosing.current = false
        setError(message)
        if (!message) popup.close(pointer)
      },
    )
  }
  return (
    <Popover open={popup.open} onOpenChange={popup.handleOpenChange}>
      <ModelTrigger
        label={model?.name ?? auth.selection?.model ?? 'Choose model'}
        reasoning={level}
        showChevron={showChevron}
      />
      <PopoverContent
        side="top"
        align="end"
        sideOffset={8}
        className="model-chip-popup"
        data-composer-model-menu
        data-pointer-transition={popup.pointerTransition ? '' : undefined}
        aria-label="Choose model"
        inert={!popup.open}
        initialFocus={popup.searchRef}
        finalFocus={popup.finalFocus}
      >
        <ModelMenu
          auth={auth}
          searchRef={popup.searchRef}
          onChoose={choose}
          error={error}
          reasoning={
            onReasoningChange ? { levels, value: level, onChange: onReasoningChange } : undefined
          }
        />
      </PopoverContent>
    </Popover>
  )
}
import type { ReasoningLevel } from '@moko/agent-contract'
