import type { ExecutionSetup } from '@moko/agent-contract/execution-setup'
import { Alert, AlertDescription } from '@moko/ui/components/alert'
import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import { Spinner } from '@moko/ui/components/spinner'
import { Switch } from '@moko/ui/components/switch'
import { useCallback, useEffect, useId, useState } from 'react'

import {
  LANGUAGE_LABELS,
  detectToolchains,
  getExecutionSetup,
  setExecutionConsent,
} from '../../lib/execution-setup'
import { SettingsCard, SettingsRow, SettingsSection } from './settings-section'

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function ToolchainList({ setup }: { setup: ExecutionSetup }) {
  if (setup.detectedAt === null) {
    return <span>Not checked yet.</span>
  }
  if (setup.toolchains.length === 0) {
    return <span>No supported toolchain found. Install Python 3 or Node.js, then check again.</span>
  }
  return (
    <ul className="mt-1 flex flex-wrap gap-2" aria-label="Detected toolchains">
      {setup.toolchains.map((toolchain) => (
        <li key={toolchain.language}>
          <Badge variant="outline">
            {LANGUAGE_LABELS[toolchain.language]} ({toolchain.command})
          </Badge>
        </li>
      ))}
    </ul>
  )
}

function SetupStatus({ setup }: { setup: ExecutionSetup }) {
  if (setup.complete) {
    return <span>Setup complete. Practice can run your code on this computer.</span>
  }
  return <span>Running code stays off until a toolchain is found and you allow local runs.</span>
}

const RUN_DETAILS = [
  'Moko runs your practice code, its tests and short prediction snippets. The model writes the tests and snippets.',
  'Snippets that touch files, the network or other programs are refused.',
  'Code runs without your environment variables, but with your user’s permissions.',
]

function RunDetails() {
  return (
    <ul className="flex flex-col gap-1.5 px-1 text-meta text-muted-foreground">
      {RUN_DETAILS.map((detail) => (
        <li key={detail} className="flex gap-2">
          <span
            aria-hidden
            className="mt-[0.55em] size-1 shrink-0 rounded-full bg-muted-foreground/60"
          />
          {detail}
        </li>
      ))}
    </ul>
  )
}

export function CodeExecutionTab() {
  const [setup, setSetup] = useState<ExecutionSetup>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const switchId = useId()

  const run = useCallback(async (action: () => Promise<ExecutionSetup>) => {
    setBusy(true)
    setError(undefined)
    try {
      setSetup(await action())
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    void run(getExecutionSetup)
  }, [run])

  return (
    <div className="flex flex-col gap-8">
      <SettingsSection
        title="Code execution"
        description={
          setup === undefined ? (
            <Spinner aria-label="Loading setup" />
          ) : (
            <SetupStatus setup={setup} />
          )
        }
      >
        {error !== undefined && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <SettingsCard>
          <SettingsRow
            title="Toolchains"
            description={setup === undefined ? undefined : <ToolchainList setup={setup} />}
            control={
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                aria-busy={busy}
                onClick={() => void run(detectToolchains)}
              >
                {busy ? <Spinner /> : undefined}
                Check for toolchains
              </Button>
            }
          />
          <SettingsRow
            title="Run code on this computer"
            htmlFor={switchId}
            description="With your own toolchain, outside a sandbox."
            control={
              setup === undefined ? undefined : (
                <Switch
                  id={switchId}
                  aria-label="Allow running code on this computer"
                  checked={setup.consented}
                  disabled={busy}
                  onCheckedChange={(checked) => void run(() => setExecutionConsent(checked))}
                />
              )
            }
          />
        </SettingsCard>
        <RunDetails />
      </SettingsSection>
    </div>
  )
}
