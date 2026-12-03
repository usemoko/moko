import { Alert, AlertDescription, AlertTitle } from '@moko/ui/components/alert'
import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import { Input } from '@moko/ui/components/input'
import { Item, ItemContent, ItemDescription, ItemTitle } from '@moko/ui/components/item'
import { ChevronDown, ChevronRight, Search } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

import type { ProviderDescriptor } from '../lib/agent-auth'
import {
  PROVIDER_LABELS,
  refreshAgentAuth,
  refreshAgentProviders,
  startAgentLogin,
} from '../lib/agent-auth'
import { ProviderLogin } from './provider-login'
import { useAgentAuthSnapshot } from './use-agent-auth/snapshot'

function providerDescription(provider: ProviderDescriptor): string {
  const oauth = provider.authTypes.includes('oauth')
  const apiKey = provider.authTypes.includes('api_key')
  if (oauth && apiKey) {
    return 'Sign in with your subscription or an API key'
  }
  return oauth ? 'Sign in with your subscription' : 'Use an API key'
}

function ProviderActions({ provider, busy }: { provider: ProviderDescriptor; busy: boolean }) {
  const oauth = provider.authTypes.includes('oauth')
  const apiKey = provider.authTypes.includes('api_key')
  return (
    <div className="flex flex-wrap gap-2 px-2 pb-2">
      {oauth ? (
        <Button
          type="button"
          disabled={busy}
          onClick={() => void startAgentLogin(provider.id, 'oauth')}
        >
          Continue in browser
        </Button>
      ) : undefined}
      {apiKey ? (
        <Button
          type="button"
          disabled={busy}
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
  busy: boolean
  onToggle: () => void
}

function ProviderRow({ provider, expanded, busy, onToggle }: ProviderRowProps) {
  const label = PROVIDER_LABELS[provider.id] ?? provider.name
  const Chevron = expanded ? ChevronDown : ChevronRight
  const actionsId = `provider-actions-${provider.id}`
  const rowId = `provider-${provider.id}`
  return (
    <Item variant="outline" className="flex-col items-stretch">
      <Button
        type="button"
        variant="ghost"
        id={rowId}
        className="h-auto w-full items-start justify-start py-3 text-start whitespace-normal hover:bg-muted/50"
        aria-expanded={expanded}
        aria-controls={actionsId}
        onClick={onToggle}
      >
        <Chevron size={16} strokeWidth={1.5} className="mt-2" aria-hidden="true" />
        <span
          aria-hidden="true"
          className="grid size-8 shrink-0 place-items-center rounded-md bg-muted text-xs font-semibold text-muted-foreground"
        >
          {label.slice(0, 1).toUpperCase()}
        </span>
        <ItemContent className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <ItemTitle className="line-clamp-none text-ui wrap-anywhere">{label}</ItemTitle>
            {provider.authTypes.includes('oauth') ? (
              <Badge variant="outline">Subscription</Badge>
            ) : null}
            {provider.authTypes.includes('api_key') ? (
              <Badge variant="outline">API key</Badge>
            ) : null}
          </div>
          <ItemDescription className="line-clamp-none text-start text-meta wrap-anywhere">
            {providerDescription(provider)}
          </ItemDescription>
        </ItemContent>
      </Button>
      <div id={actionsId} hidden={!expanded}>
        {expanded ? <ProviderActions provider={provider} busy={busy} /> : null}
      </div>
    </Item>
  )
}

export function ProviderList() {
  const auth = useAgentAuthSnapshot()
  const [expandedId, setExpandedId] = useState<string>()
  const [query, setQuery] = useState('')
  const [retrying, setRetrying] = useState(false)
  const searchId = useId()
  const search = useRef<HTMLInputElement>(null)
  const activeProvider = auth.login?.provider
  const previousProvider = useRef<string | undefined>(undefined)
  const providers = auth.providers ?? []
  const sessionFailed = auth.status === 'error'
  const catalogFailed = auth.providersError === true
  const loading = !sessionFailed && !catalogFailed && auth.providers === undefined

  useEffect(() => {
    const previous = previousProvider.current
    previousProvider.current = activeProvider
    if (previous && !activeProvider && document.activeElement === document.body) {
      const target = document.getElementById(`provider-${previous}`) ?? search.current
      target?.focus()
    }
  }, [activeProvider])

  async function retry() {
    if (retrying) return
    setRetrying(true)
    try {
      if (sessionFailed) await refreshAgentAuth()
      else await refreshAgentProviders()
    } finally {
      setRetrying(false)
    }
  }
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
    <div className="flex min-w-0 flex-col gap-3">
      {auth.login ? (
        <ProviderLogin
          key={auth.login.provider}
          login={auth.login}
          provider={
            PROVIDER_LABELS[auth.login.provider] ??
            providers.find(({ id }) => id === auth.login?.provider)?.name ??
            auth.login.provider
          }
        />
      ) : null}
      {providers.length > 0 ? (
        <>
          <p className="text-meta text-muted-foreground">
            Choose a provider you already use. Sign in with a subscription, or connect with an API
            key when you have one.
          </p>
          <div className="relative">
            <label htmlFor={searchId} className="sr-only">
              Search providers
            </label>
            <Search
              size={16}
              strokeWidth={1.5}
              aria-hidden="true"
              className="pointer-events-none absolute inset-s-3 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              id={searchId}
              ref={search}
              placeholder="Search providers…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="ps-9"
            />
          </div>
        </>
      ) : null}
      {filteredProviders.map((provider) => (
        <ProviderRow
          key={provider.id}
          provider={provider}
          expanded={expandedId === provider.id}
          busy={auth.login !== undefined}
          onToggle={() =>
            setExpandedId((current) => (current === provider.id ? undefined : provider.id))
          }
        />
      ))}
      <p role="status" className="px-1 text-meta wrap-anywhere empty:sr-only">
        {loading ? 'Loading providers…' : null}
        {providers.length > 0 && filteredProviders.length === 0
          ? `No providers match “${query.trim()}”. Clear the search to see all providers.`
          : null}
      </p>
      {sessionFailed || catalogFailed || auth.providers?.length === 0 ? (
        <Alert variant={sessionFailed || catalogFailed ? 'destructive' : 'default'}>
          <AlertTitle>
            {sessionFailed
              ? 'Couldn’t connect to Moko’s local agent.'
              : catalogFailed
                ? 'Couldn’t load providers.'
                : 'No providers are available.'}
          </AlertTitle>
          <AlertDescription>
            {sessionFailed
              ? 'Retry the connection. If it still fails, quit and reopen Moko.'
              : 'Retry to check for providers again.'}
          </AlertDescription>
          <Button
            type="button"
            variant="outline"
            className="mt-2 w-fit"
            aria-disabled={retrying || undefined}
            onClick={() => void retry()}
          >
            {retrying ? 'Retrying…' : 'Retry'}
          </Button>
        </Alert>
      ) : null}
      {auth.error ? (
        <Alert variant="destructive">
          <AlertTitle>Couldn&apos;t connect. Try again.</AlertTitle>
          <AlertDescription className="wrap-anywhere">{auth.error}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  )
}
