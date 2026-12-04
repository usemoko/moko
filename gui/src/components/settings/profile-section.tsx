import type { LearnerProfile, ProfileEntry } from '@moko/agent-contract/learner-profile'
import { Alert, AlertDescription } from '@moko/ui/components/alert'
import { Button } from '@moko/ui/components/button'
import { Input } from '@moko/ui/components/input'
import { Spinner } from '@moko/ui/components/spinner'
import { Switch } from '@moko/ui/components/switch'
import { useCallback, useEffect, useState } from 'react'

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
import { preferenceFor } from '../../lib/teaching-preferences'
import { trainingSettingsUrl } from '../../lib/training-settings'
import { useAgentAuthSnapshot } from '../use-agent-auth/snapshot'
import { PreferenceSelect, ProfileEntryRow } from './profile-entry-row'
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

function NewEntryForm({ onAdd }: { onAdd: (text: string, preference: string) => Promise<void> }) {
  const [text, setText] = useState('')
  const [preference, setPreference] = useState('')
  const submit = async () => {
    await onAdd(text.trim(), preference)
    setText('')
    setPreference('')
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
      <PreferenceSelect
        label="New entry teaching preference"
        value={preference}
        onChange={setPreference}
      />
      <Button type="submit" size="sm" disabled={text.trim().length === 0}>
        Add entry
      </Button>
    </form>
  )
}

export function ProfileSection() {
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
          <label className="flex items-center gap-2 text-ui">
            <Switch
              aria-label="Use my profile in teaching"
              checked={!profile.paused}
              onCheckedChange={(checked) =>
                void run(async () => setProfile(await setProfilePaused(!checked)))
              }
            />
            {profile.paused ? 'Paused' : 'In use'}
          </label>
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
            You have more than {profile.statedCap} Stated entries. Delete some so the most important
            ones keep reaching Moko.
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
            onAdd={(text, preference) =>
              run(() => addProfileEntry(text, preferenceFor(preference)))
            }
          />
        </>
      )}
    </section>
  )
}
