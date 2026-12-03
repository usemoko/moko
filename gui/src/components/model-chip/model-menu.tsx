import type { ReasoningLevel } from '@moko/agent-contract'
import { Button } from '@moko/ui/components/button'
import { Input } from '@moko/ui/components/input'
import { NativeSelect, NativeSelectOption } from '@moko/ui/components/native-select'
import { Check, Search } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import type { KeyboardEvent, RefObject } from 'react'

import { accountLabel, PROVIDER_LABELS } from '../../lib/agent-auth'
import type { AgentAuthState, ModelOption, ProviderAccount } from '../../lib/agent-auth'
import { modelsForAccount } from '../../lib/picker/selection'
import { ComposerName } from '../composer/composer-name'
import { searchText } from '../composer/mention-text'

export interface ModelMatch {
  account: ProviderAccount
  model: ModelOption
}

export interface ReasoningSettings {
  levels: ReasoningLevel[]
  value?: ReasoningLevel
  onChange: (value?: ReasoningLevel) => void
}

export const reasoningLabels: Record<ReasoningLevel, string> = {
  off: 'Off',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Maximum',
}

function matchesForProvider(
  auth: AgentAuthState,
  provider: string | undefined,
  query: string,
): ModelMatch[] {
  const text = searchText(query.trim())
  return auth.accounts
    .filter((account) => account.provider === provider)
    .flatMap((account) =>
      modelsForAccount(auth.models, account.provider, account)
        .filter((model) =>
          searchText(`${model.name} ${model.id} ${accountLabel(account)}`).includes(text),
        )
        .map((model) => ({ account, model })),
    )
}

function useModelMenu(
  auth: AgentAuthState,
  onChoose: (match: ModelMatch, pointer: boolean) => void,
  listRef: RefObject<HTMLDivElement | null>,
) {
  const providers = [...new Set(auth.accounts.map((account) => account.provider))]
  const [provider, setProvider] = useState(auth.selection?.provider ?? providers[0])
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(-1)
  const id = useId()
  const selectedProvider = providers.includes(provider ?? '') ? provider : providers[0]
  const matches = matchesForProvider(auth, selectedProvider, query)
  const resetList = (): void => {
    setActiveIndex(-1)
    if (listRef.current) listRef.current.scrollTop = 0
  }
  const handleKeys = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing || matches.length === 0) {
      return
    }
    if (['Enter', 'ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault()
    }
    if (event.key === 'Enter') {
      chooseActive(matches, activeIndex, onChoose)
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const next = nextIndex(activeIndex, event.key === 'ArrowDown' ? 1 : -1, matches.length)
      setActiveIndex(next)
      listRef.current
        ?.querySelector<HTMLElement>(`[data-index="${next}"]`)
        ?.scrollIntoView?.({ block: 'nearest' })
    }
  }
  return {
    providers,
    selectedProvider,
    setProvider,
    query,
    setQuery,
    activeIndex,
    resetList,
    id,
    matches,
    handleKeys,
  }
}

function chooseActive(
  matches: ModelMatch[],
  activeIndex: number,
  onChoose: (match: ModelMatch, pointer: boolean) => void,
): void {
  const match = matches[Math.max(activeIndex, 0)]
  if (match) {
    onChoose(match, false)
  }
}

function nextIndex(activeIndex: number, step: number, length: number): number {
  let current = activeIndex
  if (current < 0) {
    current = step === 1 ? -1 : 0
  }
  return (current + step + length) % length
}

type MenuState = ReturnType<typeof useModelMenu>

function ProviderList({ menu }: { menu: MenuState }) {
  return (
    <fieldset className="model-chip-providers" aria-label="Providers">
      {menu.providers.map((name) => (
        <Button
          key={name}
          type="button"
          variant="ghost"
          size="sm"
          aria-pressed={name === menu.selectedProvider}
          onClick={() => {
            menu.setProvider(name)
            menu.resetList()
          }}
        >
          {PROVIDER_LABELS[name] ?? name}
        </Button>
      ))}
    </fieldset>
  )
}

function ModelSearch({
  menu,
  searchRef,
}: {
  menu: MenuState
  searchRef: RefObject<HTMLInputElement | null>
}) {
  return (
    <div className="model-chip-search">
      <Search
        size={14}
        strokeWidth={1.5}
        className="pointer-events-none absolute inset-s-2 top-1/2 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <Input
        ref={searchRef}
        className="ps-7"
        aria-label="Search models"
        placeholder="Search models…"
        type="search"
        value={menu.query}
        aria-controls={menu.id}
        aria-activedescendant={
          menu.activeIndex >= 0 && menu.matches[menu.activeIndex]
            ? `${menu.id}-${menu.activeIndex}`
            : undefined
        }
        onChange={(event) => {
          menu.setQuery(event.currentTarget.value)
          menu.resetList()
        }}
        onKeyDown={menu.handleKeys}
      />
    </div>
  )
}

function ModelOptionButton({
  match,
  index,
  id,
  activeIndex,
  auth,
  onChoose,
}: {
  match: ModelMatch
  index: number
  id: string
  activeIndex: number
  auth: AgentAuthState
  onChoose: (match: ModelMatch, pointer: boolean) => void
}) {
  const { account, model } = match
  const checked =
    auth.selection?.provider === account.provider &&
    auth.selection.account === account.key &&
    auth.selection.model === model.id
  return (
    <Button
      id={`${id}-${index}`}
      data-index={index}
      data-active={activeIndex === index}
      type="button"
      role="menuitemradio"
      variant="ghost"
      size="sm"
      aria-checked={checked}
      className="model-chip-option h-auto justify-start font-normal"
      onClick={(event) => onChoose(match, event.detail > 0)}
    >
      <span className="min-w-0 flex-1">
        <ComposerName name={model.name} tailLength={10} />
        <span className="block truncate text-meta">{accountLabel(account)}</span>
      </span>
      {checked && <Check size={16} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />}
    </Button>
  )
}

export function ModelMenu({
  auth,
  searchRef,
  onChoose,
  error,
  reasoning,
}: {
  auth: AgentAuthState
  searchRef: RefObject<HTMLInputElement | null>
  onChoose: (match: ModelMatch, pointer: boolean) => void
  error: string
  reasoning?: ReasoningSettings
}) {
  const listRef = useRef<HTMLDivElement>(null)
  const menu = useModelMenu(auth, onChoose, listRef)
  return (
    <>
      <div className="model-chip-grid">
        <ProviderList menu={menu} />
        <div className="min-w-0">
          <ModelSearch menu={menu} searchRef={searchRef} />
          <div
            ref={listRef}
            id={menu.id}
            className="model-chip-list"
            role="menu"
            aria-label="Models"
          >
            {menu.matches.map((match, index) => (
              <ModelOptionButton
                key={`${match.account.key}:${match.model.id}`}
                match={match}
                index={index}
                id={menu.id}
                activeIndex={menu.activeIndex}
                auth={auth}
                onChoose={onChoose}
              />
            ))}
            {menu.matches.length === 0 && (
              <output className="block p-3 text-muted-foreground">No models found.</output>
            )}
          </div>
        </div>
      </div>
      <div className="model-chip-footer">
        <span>Applies to all chats</span>
        {reasoning && <ReasoningPicker settings={reasoning} />}
        {error && <span role="alert">{error}</span>}
      </div>
    </>
  )
}

function ReasoningPicker({ settings }: { settings: ReasoningSettings }) {
  if (!settings.levels.length) return null
  return (
    <div className="flex items-center gap-2">
      <span aria-hidden="true">Reasoning</span>
      <NativeSelect
        size="sm"
        aria-label="Reasoning"
        value={settings.value ?? ''}
        onChange={(event) => {
          const value = event.currentTarget.value
          settings.onChange(settings.levels.find((level) => level === value))
        }}
      >
        <NativeSelectOption value="">Default</NativeSelectOption>
        {settings.levels.map((level) => (
          <NativeSelectOption value={level} key={level}>
            {reasoningLabels[level]}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </div>
  )
}
