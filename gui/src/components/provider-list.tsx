import { Alert, AlertDescription, AlertTitle } from '@moko/ui/components/alert'
import { Button } from '@moko/ui/components/button'
import { Card } from '@moko/ui/components/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@moko/ui/components/dialog'
import { Input } from '@moko/ui/components/input'
import { Eye, EyeOff, Plus, Search, Trash2 } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import type { Ref } from 'react'

import type { AgentAuthState, ProviderAccount, ReLoginAccount } from '../lib/agent-auth'
import {
  accountLabel,
  censorEmail,
  PROVIDER_LABELS,
  refreshAgentAuth,
  refreshAgentProviders,
  removeAgentAccount,
  startAgentLogin,
} from '../lib/agent-auth'
import { ProviderIcon } from './provider-icon'
import { ProviderLogin } from './provider-login'
import { useAgentAuthSnapshot } from './use-agent-auth/snapshot'

const SEARCH_THRESHOLD = 8

interface ProviderTile {
  id: string
  label: string
  authTypes: readonly string[]
  accounts: ProviderAccount[]
  reLogin: ReLoginAccount[]
}

function buildTiles(auth: AgentAuthState): ProviderTile[] {
  const tiles = new Map<string, ProviderTile>()
  const tileFor = (id: string, name = id, authTypes: readonly string[] = []) => {
    let tile = tiles.get(id)
    if (tile === undefined) {
      tile = { id, label: PROVIDER_LABELS[id] ?? name, authTypes, accounts: [], reLogin: [] }
      tiles.set(id, tile)
    }
    return tile
  }
  for (const provider of auth.providers ?? []) {
    tileFor(provider.id, provider.name, provider.authTypes)
  }
  for (const account of auth.accounts) tileFor(account.provider).accounts.push(account)
  for (const entry of auth.reLogin) tileFor(entry.provider).reLogin.push(entry)
  const connected = (tile: ProviderTile) => tile.accounts.length + tile.reLogin.length > 0
  return [...tiles.values()].sort((a, b) => Number(connected(b)) - Number(connected(a)))
}

interface ConnectProps {
  tile: ProviderTile
  busy: boolean
  onDone: () => void
}

function ConnectActions({ tile, busy, onDone }: ConnectProps) {
  const oauth = tile.authTypes.includes('oauth')
  const apiKey = tile.authTypes.includes('api_key')
  if (!oauth && !apiKey) return undefined
  const start = (type: 'oauth' | 'api_key') => {
    onDone()
    void startAgentLogin(tile.id, type)
  }
  return (
    <DialogFooter>
      {apiKey ? (
        <Button
          type="button"
          variant={oauth ? 'outline' : 'secondary'}
          disabled={busy}
          onClick={() => start('api_key')}
        >
          Use an API key
        </Button>
      ) : undefined}
      {oauth ? (
        <Button type="button" variant="secondary" disabled={busy} onClick={() => start('oauth')}>
          Continue in browser
        </Button>
      ) : undefined}
    </DialogFooter>
  )
}

function AddAccountCard({ tile, busy, onDone }: ConnectProps) {
  const [choosing, setChoosing] = useState(false)
  if (choosing) return <ConnectActions tile={tile} busy={busy} onDone={onDone} />
  const [only] = tile.authTypes
  const single = tile.authTypes.length === 1 && (only === 'oauth' || only === 'api_key')
  return (
    <Card
      size="sm"
      render={<button type="button" disabled={busy} />}
      className="flex-row items-center justify-center gap-2 border-dashed px-3 text-ui text-muted-foreground"
      onClick={() => {
        if (single) {
          onDone()
          void startAgentLogin(tile.id, only)
        } else {
          setChoosing(true)
        }
      }}
    >
      <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
      Add another account
    </Card>
  )
}

interface Reveal {
  reveal: boolean
  onRevealChange: (reveal: boolean) => void
}

export function RevealButton({ reveal, onRevealChange }: Reveal) {
  const Icon = reveal ? EyeOff : Eye
  return (
    <Button
      type="button"
      size="icon-sm"
      variant="secondary"
      aria-label={reveal ? 'Hide emails' : 'Show emails'}
      aria-pressed={reveal}
      onClick={() => onRevealChange(!reveal)}
    >
      <Icon size={14} strokeWidth={1.5} aria-hidden="true" />
    </Button>
  )
}

function ConnectedAccount({
  account,
  selected,
  reveal,
  onRevealChange,
}: { account: ProviderAccount; selected: boolean } & Reveal) {
  const title = accountLabel(account)
  return (
    <li
      aria-current={selected || undefined}
      className="flex items-start justify-between gap-2 px-3 py-3 aria-[current=true]:bg-success/10"
    >
      <div className="flex min-w-0 flex-col">
        <span className="flex min-w-0 items-center gap-1 text-ui">
          <span className="truncate">
            {account.type === 'oauth' ? accountLabel(account, { masked: !reveal }) : 'API key'}
          </span>
          {account.email === undefined ? undefined : (
            <RevealButton reveal={reveal} onRevealChange={onRevealChange} />
          )}
        </span>
        {account.type === 'oauth' ? (
          <span className="text-meta text-muted-foreground">Subscription</span>
        ) : undefined}
      </div>
      <Button
        type="button"
        size="icon-sm"
        variant="secondary"
        className="text-destructive"
        aria-label={`Remove ${title}`}
        onClick={() => void removeAgentAccount(account.provider, account.key)}
      >
        <Trash2 aria-hidden="true" />
      </Button>
    </li>
  )
}

function ReLoginEntry({
  entry,
  busy,
  onDone,
  reveal,
}: {
  entry: ReLoginAccount
  busy: boolean
  onDone: () => void
  reveal: boolean
}) {
  const email = entry.email === undefined || reveal ? entry.email : censorEmail(entry.email)
  const identity = [email, entry.orgName].filter(Boolean).join(' · ')
  return (
    <li className="flex items-center gap-2 bg-warning/10 px-3 py-3">
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-ui">{identity || 'Subscription'}</span>
        <span className="text-meta text-muted-foreground">Needs sign-in</span>
      </div>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={() => {
          onDone()
          void startAgentLogin(entry.provider, 'oauth')
        }}
      >
        Reconnect
      </Button>
    </li>
  )
}

function TileStatus({
  tile,
  selected,
  reveal,
}: {
  tile: ProviderTile
  selected: boolean
  reveal: boolean
}) {
  if (tile.reLogin.length > 0) {
    return <span className="text-meta text-warning">Needs sign-in</span>
  }
  const [first] = tile.accounts
  if (first === undefined) return undefined
  const summary =
    tile.accounts.length > 1
      ? `${tile.accounts.length} accounts`
      : first.type === 'oauth'
        ? accountLabel(first, { masked: !reveal })
        : 'API key'
  return (
    <span className="flex max-w-full min-w-0 items-center gap-1.5 text-meta text-muted-foreground">
      {selected ? (
        <span
          role="img"
          aria-label="Selected"
          className="size-1.5 shrink-0 rounded-full bg-success"
        />
      ) : undefined}
      <span className="truncate">{summary}</span>
    </span>
  )
}

function ProviderTileCard({
  tile,
  busy,
  selection,
  reveal,
  onRevealChange,
}: {
  tile: ProviderTile
  busy: boolean
  selection: AgentAuthState['selection']
} & Reveal) {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  const isSelected = (account: ProviderAccount) =>
    selection?.provider === account.provider && selection.account === account.key
  const connected = tile.accounts.length + tile.reLogin.length > 0
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Card
            size="sm"
            id={`provider-${tile.id}`}
            render={<button type="button" />}
            className="min-w-0 flex-row items-center gap-3 px-3"
          />
        }
      >
        <ProviderIcon provider={tile.id} label={tile.label} />
        <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
          <span className="max-w-full truncate text-ui">{tile.label}</span>
          <TileStatus tile={tile} selected={tile.accounts.some(isSelected)} reveal={reveal} />
        </span>
      </DialogTrigger>
      <DialogContent className="gap-5 sm:max-w-md">
        <DialogHeader className="flex-row items-center gap-3">
          <ProviderIcon provider={tile.id} label={tile.label} className="size-10" />
          <div className="flex flex-col gap-0.5">
            <DialogTitle className="text-heading">{tile.label}</DialogTitle>
            <DialogDescription className="text-ui">
              {connected ? 'Your connected accounts.' : 'Connect an account to chat with it.'}
            </DialogDescription>
          </div>
        </DialogHeader>
        {connected ? (
          <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-lg border bg-card">
            {tile.reLogin.map((entry) => (
              <ReLoginEntry
                key={`relogin:${entry.email ?? ''}:${entry.orgName ?? ''}`}
                entry={entry}
                busy={busy}
                onDone={close}
                reveal={reveal}
              />
            ))}
            {tile.accounts.map((account) => (
              <ConnectedAccount
                key={account.key}
                account={account}
                selected={isSelected(account)}
                reveal={reveal}
                onRevealChange={onRevealChange}
              />
            ))}
          </ul>
        ) : undefined}
        {connected ? (
          <AddAccountCard tile={tile} busy={busy} onDone={close} />
        ) : (
          <ConnectActions tile={tile} busy={busy} onDone={close} />
        )}
      </DialogContent>
    </Dialog>
  )
}

function CatalogAlert({
  sessionFailed,
  catalogFailed,
}: {
  sessionFailed: boolean
  catalogFailed: boolean
}) {
  const [retrying, setRetrying] = useState(false)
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
  return (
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
          ? 'Retry to restart it. If it still fails, quit and reopen Moko.'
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
  )
}

function ProviderSearch({
  value,
  onChange,
  inputRef,
}: {
  value: string
  onChange: (value: string) => void
  inputRef: Ref<HTMLInputElement>
}) {
  const searchId = useId()
  return (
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
        ref={inputRef}
        placeholder="Search providers…"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="ps-9"
      />
    </div>
  )
}

export function ProviderList({ reveal: controlled, onRevealChange }: Partial<Reveal> = {}) {
  const auth = useAgentAuthSnapshot()
  const [uncontrolled, setUncontrolled] = useState(false)
  const reveal = controlled ?? uncontrolled
  const setReveal = onRevealChange ?? setUncontrolled
  const [query, setQuery] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const activeProvider = auth.login?.provider
  const previousProvider = useRef<string | undefined>(undefined)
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

  const tiles = buildTiles(auth)
  const normalizedQuery = query.trim().toLocaleLowerCase()
  const filteredTiles = tiles.filter(
    (tile) =>
      normalizedQuery.length === 0 ||
      [tile.label, tile.id].some((value) => value.toLocaleLowerCase().includes(normalizedQuery)),
  )
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {auth.login ? (
        <ProviderLogin
          key={auth.login.provider}
          login={auth.login}
          provider={auth.login.provider}
          label={tiles.find(({ id }) => id === auth.login?.provider)?.label ?? auth.login.provider}
        />
      ) : null}
      {tiles.length > SEARCH_THRESHOLD ? (
        <ProviderSearch value={query} onChange={setQuery} inputRef={search} />
      ) : null}
      <div className="grid grid-cols-1 gap-2 min-[28rem]:grid-cols-2 sm:grid-cols-3">
        {filteredTiles.map((tile) => (
          <ProviderTileCard
            key={tile.id}
            tile={tile}
            busy={auth.login !== undefined}
            selection={auth.selection}
            reveal={reveal}
            onRevealChange={setReveal}
          />
        ))}
      </div>
      <p role="status" className="px-1 text-meta wrap-anywhere empty:sr-only">
        {loading ? 'Loading providers…' : null}
        {tiles.length > 0 && filteredTiles.length === 0
          ? `No providers match “${query.trim()}”. Clear the search to see all providers.`
          : null}
      </p>
      {sessionFailed || catalogFailed || auth.providers?.length === 0 ? (
        <CatalogAlert sessionFailed={sessionFailed} catalogFailed={catalogFailed} />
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
