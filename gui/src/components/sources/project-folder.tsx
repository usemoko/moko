import { Button } from '@moko/ui/components/button'
import { Input } from '@moko/ui/components/input'
import { Folder } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'

import { attachProjectRepo, detachProjectRepo, getProjectRepo } from '../../lib/project-repo'
import type { ProjectRepo } from '../../lib/project-repo'
import { InlineError } from '../inline-error'
import { SettingsSection } from '../settings/settings-section'

const EXPLAINER =
  'In Repo mode Moko reads this folder to plan your work as steps. It never changes files or runs code.'
const PRIVACY = 'Files go to your provider only after you allow Project sources for that account.'

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function useProjectFolder(projectId: string) {
  const [repo, setRepo] = useState<ProjectRepo | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)

  useEffect(() => {
    let cancelled = false
    getProjectRepo(projectId).then(
      (next) => {
        if (!cancelled) setRepo(next)
      },
      (error_: unknown) => {
        if (!cancelled) setError(message(error_))
      },
    )
    return () => {
      cancelled = true
    }
  }, [projectId])

  const run = (action: () => Promise<ProjectRepo | null>): void => {
    setBusy(true)
    setError(undefined)
    action()
      .then(setRepo, (error_: unknown) => setError(message(error_)))
      .finally(() => setBusy(false))
  }

  return {
    repo,
    busy,
    error,
    attach: (rootPath: string) => run(() => attachProjectRepo(projectId, rootPath)),
    detach: () => run(() => detachProjectRepo(projectId)),
  }
}

function ProjectFolder({ projectId }: { projectId: string }) {
  const folder = useProjectFolder(projectId)
  const [draft, setDraft] = useState('')

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    const rootPath = draft.trim()
    if (rootPath.length > 0) folder.attach(rootPath)
  }

  return (
    <SettingsSection title="Project folder" description={EXPLAINER}>
      <div className="rounded-lg border bg-card px-4 py-3">
        {folder.repo ? (
          <div className="flex items-center gap-3">
            <Folder
              size={16}
              strokeWidth={1.5}
              aria-hidden="true"
              className="shrink-0 text-muted-foreground"
            />
            <code className="min-w-0 flex-1 truncate text-ui" title={folder.repo.rootPath}>
              {folder.repo.rootPath}
            </code>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="text-destructive"
              disabled={folder.busy}
              onClick={folder.detach}
            >
              Detach
            </Button>
          </div>
        ) : folder.repo === null ? (
          <form className="flex items-center gap-2" onSubmit={handleSubmit}>
            <Input
              aria-label="Project folder path"
              placeholder="/home/you/code/my-app"
              className="font-mono"
              value={draft}
              disabled={folder.busy}
              onChange={(event) => setDraft(event.target.value)}
            />
            <Button
              type="submit"
              size="sm"
              variant="secondary"
              disabled={folder.busy || draft.trim().length === 0}
            >
              Attach
            </Button>
          </form>
        ) : (
          <p className="text-ui text-muted-foreground">Loading…</p>
        )}
      </div>
      <p className="text-meta text-muted-foreground">{PRIVACY}</p>
      {folder.error ? <InlineError message={folder.error} /> : undefined}
    </SettingsSection>
  )
}

export { ProjectFolder }
