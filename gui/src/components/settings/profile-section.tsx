import type {
  LearnerProfile,
  ProfileEntry,
  ProfileStatedCategory,
} from '@moko/agent-contract/learner-profile'
import { Alert, AlertDescription } from '@moko/ui/components/alert'
import { Button } from '@moko/ui/components/button'
import { Field, FieldLabel } from '@moko/ui/components/field'
import { Input } from '@moko/ui/components/input'
import { Spinner } from '@moko/ui/components/spinner'
import { Switch } from '@moko/ui/components/switch'
import { useCallback, useEffect, useId, useState } from 'react'

import { accountLabel, PROVIDER_LABELS } from '../../lib/agent-auth'
import {
  addProfileEntry,
  deleteProfileEntry,
  dismissProfileEntry,
  getProfile,
  reconfirmProfileEntry,
  setProfilePaused,
  unmergeProfileEntry,
  updateProfileEntry,
} from '../../lib/learner-profile'
import { openExternal } from '../../lib/open-external'
import { dialLinkFor } from '../../lib/teaching-text'
import { trainingSettingsUrl } from '../../lib/training-settings'
import { useAgentAuthSnapshot } from '../use-agent-auth/snapshot'
import { CategorySelect, DialLinkSelect, ProfileEntryRow } from './profile-entry-row'
import type { ProfileEntryActions } from './profile-entry-row'

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function ProviderDisclosure({ paused }: { paused: boolean }) {
  const auth = useAgentAuthSnapshot()
  const selection = auth.selection ?? undefined
  const account =
    selection === undefined
      ? undefined
      : auth.accounts.find(
          (candidate) =>
            candidate.provider === selection.provider && candidate.key === selection.account,
        )
  if (selection === undefined || account === undefined) {
    return (
      <p className="text-body text-muted-foreground">
        Active entries go to your selected provider account with every turn.
      </p>
    )
  }
  const provider = PROVIDER_LABELS[account.provider] ?? account.provider
  const url = trainingSettingsUrl(account.provider)
  return (
    <p className="text-body text-muted-foreground">
      {paused
        ? `Paused: no entries go to ${accountLabel(account)} (${provider}). `
        : `Active entries go to ${accountLabel(account)} (${provider}) with every turn. `}
      {url !== undefined && (
        <Button
          type="button"
          variant="link"
          size="xs"
          className="h-auto p-0"
          onClick={() => void openExternal(url)}
        >
          {provider} training settings
        </Button>
      )}
    </p>
  )
}

function NewEntryForm({
  onAdd,
}: {
  onAdd: (text: string, category: ProfileStatedCategory, dialLink: string) => Promise<void>
}) {
  const [text, setText] = useState('')
  const [category, setCategory] = useState<ProfileStatedCategory>('preference')
  const [dialLink, setDialLink] = useState('')
  const submit = async () => {
    await onAdd(text.trim(), category, dialLink)
    setText('')
    setCategory('preference')
    setDialLink('')
  }
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (text.trim().length > 0) void submit()
      }}
    >
      <Input
        aria-label="New entry"
        className="min-w-48 flex-1"
        placeholder="Tell Moko something about you"
        maxLength={90}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <CategorySelect label="New entry kind" value={category} onChange={setCategory} />
      <DialLinkSelect
        label="New entry Teaching dial level"
        value={dialLink}
        onChange={setDialLink}
      />
      <Button type="submit" size="sm" disabled={text.trim().length === 0}>
        Add entry
      </Button>
    </form>
  )
}

export function ProfileSection() {
  const switchId = useId()
  const [profile, setProfile] = useState<LearnerProfile | undefined>()
  const [error, setError] = useState<string | undefined>()

  const reload = useCallback(async () => {
    try {
      setProfile(await getProfile())
      setError(undefined)
    } catch (caught) {
      setError(errorMessage(caught))
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const run = async (action: () => Promise<unknown>) => {
    try {
      await action()
      await reload()
    } catch (caught) {
      setError(errorMessage(caught))
    }
  }

  const actions: ProfileEntryActions = {
    onSave: (entry: ProfileEntry, patch) => run(() => updateProfileEntry(entry.id, patch)),
    onDelete: (entry) => void run(() => deleteProfileEntry(entry.id)),
    onDismiss: (entry) => void run(() => dismissProfileEntry(entry.id)),
    onReconfirm: (entry) => void run(() => reconfirmProfileEntry(entry.id)),
    onUnmerge: (entry) => void run(() => unmergeProfileEntry(entry.id)),
  }

  return (
    <section className="flex flex-col gap-3" aria-labelledby="learner-profile-label">
      <div className="flex items-center justify-between gap-4">
        <h3 id="learner-profile-label" className="text-heading">
          Learner profile
        </h3>
        {profile !== undefined && (
          <Field orientation="horizontal" className="w-auto">
            <Switch
              id={switchId}
              aria-label="Use my profile in teaching"
              checked={!profile.paused}
              onCheckedChange={(checked) =>
                void run(async () => setProfile(await setProfilePaused(!checked)))
              }
            />
            <FieldLabel htmlFor={switchId} className="text-ui">
              {profile.paused ? 'Paused' : 'In use'}
            </FieldLabel>
          </Field>
        )}
      </div>
      <p className="text-body text-muted-foreground">
        What you told Moko and what it noticed. Moko uses it only to pitch and frame teaching, never
        as evidence of what you know.
      </p>
      <ProviderDisclosure paused={profile?.paused === true} />
      {error !== undefined && (
        <p role="alert" className="text-ui text-destructive">
          {error}
        </p>
      )}
      {profile === undefined && error === undefined && <Spinner aria-label="Loading profile" />}
      {profile?.pruneRequired === true && (
        <Alert variant="warning">
          <AlertDescription>
            You have more than {profile.statedCap} Stated entries. Moko still sends them all, but
            delete the ones that no longer matter so your profile stays short.
          </AlertDescription>
        </Alert>
      )}
      {profile !== undefined && (
        <>
          {profile.entries.length === 0 ? (
            <p className="text-ui text-muted-foreground">No entries yet.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {profile.entries.map((entry) => (
                <ProfileEntryRow key={entry.id} entry={entry} actions={actions} />
              ))}
            </ul>
          )}
          <NewEntryForm
            onAdd={(text, category, value) => {
              const dialLink = dialLinkFor(value)
              return run(() =>
                addProfileEntry({
                  text,
                  category,
                  ...(dialLink !== undefined ? { dialLink } : {}),
                }),
              )
            }}
          />
        </>
      )}
    </section>
  )
}
