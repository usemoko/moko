import { Alert, AlertDescription, AlertTitle } from '@moko/ui/components/alert'
import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import { Input } from '@moko/ui/components/input'
import { Item, ItemContent, ItemDescription, ItemTitle } from '@moko/ui/components/item'
import { Spinner } from '@moko/ui/components/spinner'
import { ToggleGroup, ToggleGroupItem } from '@moko/ui/components/toggle-group'
import { ChevronDown, ChevronRight, Eye, EyeOff, Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import type { AgentAuthState, ProviderDescriptor } from '../lib/agent-auth'
import {
  cancelAgentLogin,
  PROVIDER_LABELS,
  startAgentLogin,
  submitAgentLoginSelect,
  submitAgentPaste,
} from '../lib/agent-auth'
import { useAgentAuthSnapshot } from './use-agent-auth/snapshot'

const COPIED_RESET_MS = 1500

function providerDescription(provider: ProviderDescriptor): string {
  const oauth = provider.authTypes.includes('oauth')
  const apiKey = provider.authTypes.includes('api_key')
  if (oauth && apiKey) {
    return 'Sign in with your subscription or an API key'
  }
  return oauth ? 'Sign in with your subscription' : 'Use an API key'
}

function DeviceCode({ code, uri }: { code: string; uri: string }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  return (
    <div className="flex flex-col gap-2">
      <p className="font-mono text-2xl tracking-widest">{code}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            void navigator.clipboard.writeText(code)
            setCopied(true)
            clearTimeout(timer.current)
            timer.current = setTimeout(() => setCopied(false), COPIED_RESET_MS)
          }}
        >
          {copied ? 'Copied' : 'Copy code'}
        </Button>
        <Button
          nativeButton={false}
          render={
            <a href={uri} target="_blank" rel="noreferrer" aria-label="Open verification page" />
          }
        >
          Open verification page
        </Button>
      </div>
      <p className="text-meta text-muted-foreground">
        This screen updates by itself once you finish.
      </p>
    </div>
  )
}

function PasteForm({ auth }: { auth: AgentAuthState }) {
  const [value, setValue] = useState('')
  const [shown, setShown] = useState(false)
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        void submitAgentPaste(value)
        setValue('')
      }}
    >
      <p className="text-meta text-muted-foreground">{auth.pastePending?.message}</p>
      <div className="flex gap-2">
        <Input
          aria-label="Pasted authorization code, redirect URL, or API key"
          placeholder={auth.pastePending?.placeholder ?? ''}
          type={shown ? 'text' : 'password'}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={shown ? 'Hide value' : 'Show value'}
          onClick={() => setShown((current) => !current)}
        >
          {shown ? (
            <EyeOff size={16} strokeWidth={1.5} aria-hidden="true" />
          ) : (
            <Eye size={16} strokeWidth={1.5} aria-hidden="true" />
          )}
        </Button>
        <Button type="submit">Connect</Button>
      </div>
    </form>
  )
}

function LoggingIn({ auth }: { auth: AgentAuthState }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Spinner />
        <span className="text-ui">{auth.progress ?? ''}</span>
        <Button type="button" variant="ghost" onClick={() => void cancelAgentLogin()}>
          Cancel
        </Button>
      </div>
      {auth.deviceCodePending ? (
        <DeviceCode
          code={auth.deviceCodePending.userCode}
          uri={auth.deviceCodePending.verificationUri}
        />
      ) : undefined}
      {auth.selectPrompt ? (
        <div className="flex flex-col gap-2">
          <p className="text-ui">{auth.selectPrompt.message}</p>
          <ToggleGroup
            variant="outline"
            onValueChange={(values) => {
              const [id] = values
              if (typeof id === 'string') {
                void submitAgentLoginSelect(id)
              }
            }}
          >
            {auth.selectPrompt.options.map((option) => (
              <ToggleGroupItem key={option.id} value={option.id}>
                {option.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      ) : undefined}
      {auth.pastePending ? <PasteForm auth={auth} /> : undefined}
    </div>
  )
}

function ProviderActions({
  provider,
  loggingIn,
  auth,
}: {
  provider: ProviderDescriptor
  loggingIn: boolean
  auth: AgentAuthState
}) {
  const oauth = provider.authTypes.includes('oauth')
  const apiKey = provider.authTypes.includes('api_key')
  if (loggingIn) {
    return <LoggingIn auth={auth} />
  }
  return (
    <div className="flex flex-wrap gap-2 px-2 pb-2">
      {oauth ? (
        <Button type="button" onClick={() => void startAgentLogin(provider.id, 'oauth')}>
          Continue in browser
        </Button>
      ) : undefined}
      {apiKey ? (
        <Button
          type="button"
          variant={oauth ? 'outline' : 'default'}
          onClick={() => void startAgentLogin(provider.id, 'api_key')}
        >
          Use an API key
        </Button>
      ) : undefined}
    </div>
  )
}

interface ProviderRowProps {
  provider: ProviderDescriptor
  expanded: boolean
  loggingIn: boolean
  auth: AgentAuthState
  onToggle: () => void
}

function ProviderRow({ provider, expanded, loggingIn, auth, onToggle }: ProviderRowProps) {
  const label = PROVIDER_LABELS[provider.id] ?? provider.name
  const Chevron = expanded ? ChevronDown : ChevronRight
  const actionsId = `provider-actions-${provider.id}`
  return (
    <Item variant="outline" className="flex-col items-stretch">
      <Button
        type="button"
        variant="ghost"
        className="h-auto w-full justify-start py-3 text-left hover:bg-muted/50"
        aria-expanded={expanded}
        aria-controls={actionsId}
        onClick={onToggle}
      >
        <Chevron size={16} strokeWidth={1.5} aria-hidden="true" />
        <span
          aria-hidden="true"
          className="grid size-8 shrink-0 place-items-center rounded-md bg-muted text-xs font-semibold text-muted-foreground"
        >
          {label.slice(0, 1).toUpperCase()}
        </span>
        <ItemContent>
          <ItemTitle className="text-ui">{label}</ItemTitle>
          <ItemDescription className="text-meta">{providerDescription(provider)}</ItemDescription>
        </ItemContent>
        <span className="flex shrink-0 flex-wrap gap-1">
          {provider.authTypes.includes('oauth') ? (
            <Badge variant="outline">Subscription</Badge>
          ) : null}
          {provider.authTypes.includes('api_key') ? <Badge variant="outline">API key</Badge> : null}
        </span>
      </Button>
      <div id={actionsId} hidden={!expanded}>
        <ProviderActions provider={provider} loggingIn={loggingIn} auth={auth} />
      </div>
    </Item>
  )
}

export function ProviderList() {
  const auth = useAgentAuthSnapshot()
  const [expandedId, setExpandedId] = useState<string>()
  const [query, setQuery] = useState('')
  const loggingIn = auth.status === 'logging-in'
  const failed = auth.status === 'error' || auth.error !== undefined
  const rowOwnsLogin = loggingIn && expandedId !== undefined
  const providers = auth.providers ?? []
  const normalizedQuery = query.trim().toLocaleLowerCase()
  const filteredProviders = providers.filter((provider) => {
    if (normalizedQuery.length === 0) return true
    const label = PROVIDER_LABELS[provider.id] ?? provider.name
    const searchable = [
      label,
      provider.name,
      provider.id,
      providerDescription(provider),
      ...provider.authTypes,
    ]
    return searchable.some((value) => value.toLocaleLowerCase().includes(normalizedQuery))
  })
  return (
    <div className="flex flex-col gap-3">
      {loggingIn && !rowOwnsLogin ? <LoggingIn auth={auth} /> : undefined}
      {providers.length > 0 ? (
        <>
          <p className="text-meta text-muted-foreground">
            Choose a provider you already use. Sign in with a subscription, or connect with an API
            key when you have one.
          </p>
          <div className="relative">
            <Search
              size={16}
              strokeWidth={1.5}
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              aria-label="Search providers"
              placeholder="Search providers…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="pl-9"
            />
          </div>
        </>
      ) : null}
      {filteredProviders.map((provider) => (
        <ProviderRow
          key={provider.id}
          provider={provider}
          expanded={expandedId === provider.id}
          loggingIn={loggingIn}
          auth={auth}
          onToggle={() =>
            setExpandedId((current) => (current === provider.id ? undefined : provider.id))
          }
        />
      ))}
      {providers.length > 0 && filteredProviders.length === 0 ? (
        <p className="px-1 py-3 text-meta text-muted-foreground" role="status">
          No providers match “{query.trim()}”.
        </p>
      ) : null}
      {failed ? (
        <Alert variant="destructive">
          <AlertTitle>Couldn&apos;t connect. Try again.</AlertTitle>
          {auth.error ? (
            <AlertDescription className="text-meta">{auth.error}</AlertDescription>
          ) : undefined}
        </Alert>
      ) : undefined}
    </div>
  )
}
