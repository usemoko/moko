import { Alert, AlertDescription } from '@moko/ui/components/alert'
import { Button } from '@moko/ui/components/button'
import { Label } from '@moko/ui/components/label'
import { Progress } from '@moko/ui/components/progress'
import { RadioGroup, RadioGroupItem } from '@moko/ui/components/radio-group'
import { Spinner } from '@moko/ui/components/spinner'
import { open } from '@tauri-apps/plugin-dialog'
import { Download, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import {
  addVoiceModelFile,
  applyDownloadEvent,
  cancelVoiceModelDownload,
  deleteVoiceModel,
  downloadVoiceModel,
  formatBytes,
  listVoiceModels,
  onVoiceModelDownload,
  setActiveVoiceModel,
} from '../../lib/voice/models'
import type { DownloadProgress, DownloadProgressMap, VoiceModel } from '../../lib/voice/models'
import { SettingsCard, SettingsRow, SettingsSection } from './settings-section'

const CANCELLED = 'Download cancelled'
const STARTING: DownloadProgress = { stage: 'downloading', downloaded: 0, total: 0, fraction: 0 }

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function sourceLabel(model: VoiceModel): string {
  if (!model.installed) {
    return model.custom ? 'File not found' : 'Not downloaded'
  }
  if (model.source === 'hf-cache') {
    return 'From your Hugging Face cache'
  }
  return model.source === 'custom' ? 'Custom file' : 'Downloaded'
}

function ModelStatus({ model, progress }: { model: VoiceModel; progress?: DownloadProgress }) {
  if (progress !== undefined && progress.stage !== 'failed') {
    const total = progress.total || model.bytes || 0
    const label =
      progress.stage === 'verifying'
        ? 'Checking the download…'
        : `Downloading ${formatBytes(progress.downloaded)} of ${formatBytes(total)}`
    return (
      <span className="flex w-56 flex-col gap-1.5 pt-0.5">
        <span>{label}</span>
        <Progress value={progress.fraction * 100} aria-label={`Downloading ${model.name}`} />
      </span>
    )
  }
  const size = model.bytes === null ? undefined : formatBytes(model.bytes)
  return (
    <span className="flex flex-col gap-0.5">
      <span>{[size, sourceLabel(model)].filter(Boolean).join(' · ')}</span>
      {progress?.error === undefined ? undefined : (
        <span className="text-destructive">{progress.error}</span>
      )}
    </span>
  )
}

function ModelAction({
  model,
  progress,
  onDownload,
  onCancel,
  onDelete,
}: {
  model: VoiceModel
  progress?: DownloadProgress
  onDownload: () => void
  onCancel: () => void
  onDelete: () => void
}) {
  if (progress !== undefined && progress.stage !== 'failed') {
    return (
      <Button type="button" variant="outline" size="sm" onClick={onCancel}>
        Cancel
      </Button>
    )
  }
  if (!model.installed && !model.custom) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={onDownload}>
        <Download aria-hidden="true" />
        {progress?.stage === 'failed' ? 'Retry' : 'Download'}
      </Button>
    )
  }
  if (model.deletable) {
    const verb = model.custom ? 'Remove' : 'Delete'
    return (
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={`${verb} ${model.name}`}
        title={model.custom ? 'Remove from the list (the file stays)' : 'Delete the download'}
        onClick={onDelete}
      >
        <Trash2 aria-hidden="true" />
      </Button>
    )
  }
  return undefined
}

export function VoiceTab() {
  const [models, setModels] = useState<VoiceModel[]>()
  const [progress, setProgress] = useState<DownloadProgressMap>({})
  const [error, setError] = useState<string>()
  const [adding, setAdding] = useState(false)

  const attempt = useCallback(async (action: () => Promise<unknown>) => {
    setError(undefined)
    try {
      await action()
    } catch (error_) {
      setError(errorMessage(error_))
    }
    try {
      setModels(await listVoiceModels())
    } catch (error_) {
      setError(errorMessage(error_))
    }
  }, [])

  useEffect(() => {
    const subscription = onVoiceModelDownload((event) => {
      setProgress((current) => applyDownloadEvent(current, event))
      if (event.stage === 'done') {
        void attempt(async () => {})
      }
    }).catch(() => undefined)
    void attempt(async () => {})
    return () => {
      void subscription.then((stop) => stop?.())
    }
  }, [attempt])

  const download = async (model: VoiceModel) => {
    setProgress((current) => ({ ...current, [model.id]: { ...STARTING, total: model.bytes ?? 0 } }))
    try {
      await downloadVoiceModel(model.id)
    } catch (error_) {
      const message = errorMessage(error_)
      if (message === CANCELLED) {
        return
      }
      setProgress((current) =>
        applyDownloadEvent(current, {
          id: model.id,
          stage: 'failed',
          downloaded: 0,
          total: model.bytes ?? 0,
          error: message,
        }),
      )
    }
  }

  const addFile = async () => {
    const path = await open({
      multiple: false,
      directory: false,
      title: 'Add a voice model file',
      filters: [{ name: 'GGUF model', extensions: ['gguf'] }],
    })
    if (path === null) {
      return
    }
    setAdding(true)
    await attempt(() => addVoiceModelFile(path))
    setAdding(false)
  }

  const active = models?.find((model) => model.active)?.id ?? ''

  return (
    <div className="flex flex-col gap-8">
      <SettingsSection
        title="Voice input"
        description="Speech is transcribed on this computer. Choose the model that does it."
        action={
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={adding}
            aria-busy={adding}
            onClick={() => void addFile().catch((error_) => setError(errorMessage(error_)))}
          >
            {adding ? <Spinner /> : undefined}
            Add model file…
          </Button>
        }
      >
        {error !== undefined && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {models === undefined && error === undefined && (
          <Spinner aria-label="Loading voice models" />
        )}
        {models !== undefined && (
          <RadioGroup
            value={active}
            onValueChange={(id) => void attempt(() => setActiveVoiceModel(String(id)))}
            aria-label="Voice model"
          >
            <SettingsCard>
              {models.map((model) => {
                const entry = progress[model.id] ?? (model.downloading ? STARTING : undefined)
                return (
                  <SettingsRow
                    key={model.id}
                    title={
                      <Label className="flex items-center gap-3 text-ui">
                        <RadioGroupItem value={model.id} disabled={!model.installed} />
                        <span className="truncate" title={model.name}>
                          {model.name}
                        </span>
                      </Label>
                    }
                    description={
                      <span className="block pl-7">
                        <ModelStatus model={model} progress={entry} />
                      </span>
                    }
                    control={
                      <ModelAction
                        model={model}
                        progress={entry}
                        onDownload={() => void download(model)}
                        onCancel={() => void attempt(() => cancelVoiceModelDownload(model.id))}
                        onDelete={() => void attempt(() => deleteVoiceModel(model.id))}
                      />
                    }
                  />
                )
              })}
            </SettingsCard>
          </RadioGroup>
        )}
      </SettingsSection>
    </div>
  )
}
