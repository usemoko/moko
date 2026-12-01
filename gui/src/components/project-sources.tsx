import {
  ProjectSourceDetail,
  type ProjectSource,
  type ProjectSourceCreateBody,
  type ProjectSourceMetadata,
  type ProjectSourcePatchBody,
} from '@moko/agent-contract/project-sources'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@moko/ui/components/alert-dialog'
import { Button } from '@moko/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@moko/ui/components/card'
import { Field, FieldLabel } from '@moko/ui/components/field'
import { Input } from '@moko/ui/components/input'
import { Textarea } from '@moko/ui/components/textarea'
import { useCallback, useEffect, useId, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'

import { agentClient, ensureOk, sidecarError } from '../lib/agent-client'
import type { Project } from '../lib/chat'

/**
 * Project Sources (ticket #94): list / add / open / rename / replace / remove.
 * Paste or one selected .txt/.md/.markdown file (read once; File not kept).
 * JSON routes use status checks so hono ClientResponse success payloads infer
 * (same pattern as getChat / nested createChat).
 */

interface ProjectSourcesProps {
  project: Project
  onBack: () => void
}

const SOURCE_FILE_ACCEPT = '.txt,.md,.markdown,text/plain,text/markdown'

const routes = agentClient.projects[':projectId'].sources

type FormMode =
  | { kind: 'create' }
  | { kind: 'rename'; source: ProjectSource }
  | { kind: 'replace'; source: ProjectSource }

function metaOf(source: ProjectSource): ProjectSourceMetadata {
  return { id: source.id, name: source.name, kind: source.kind }
}

function upsertSource(
  list: ProjectSourceMetadata[],
  source: ProjectSource,
): ProjectSourceMetadata[] {
  const row = metaOf(source)
  const index = list.findIndex((item) => item.id === row.id)
  if (index < 0) {
    // API lists ASC by createdAt; append so local order matches a reload.
    return [...list, row]
  }
  return list.map((item, i) => (i === index ? row : item))
}

async function listSources(projectId: string): Promise<ProjectSourceMetadata[]> {
  const response = await routes.$get({ param: { projectId } })
  if (response.status !== 200) throw await sidecarError(response)
  return (await response.json()).sources
}

async function getSource(projectId: string, sourceId: string): Promise<ProjectSource> {
  const response = await routes[':sourceId'].$get({ param: { projectId, sourceId } })
  if (response.status !== 200) throw await sidecarError(response)
  return (await response.json()).source
}

/** Create (201) or patch (200); returns the detail source. */
async function saveSource(
  projectId: string,
  input:
    | { mode: 'create'; body: ProjectSourceCreateBody }
    | { mode: 'patch'; sourceId: string; body: ProjectSourcePatchBody },
): Promise<ProjectSource> {
  if (input.mode === 'create') {
    const response = await routes.$post({ param: { projectId }, json: input.body })
    if (response.status !== 201) throw await sidecarError(response)
    return ProjectSourceDetail.assert(await response.json()).source
  }
  const response = await routes[':sourceId'].$patch({
    param: { projectId, sourceId: input.sourceId },
    json: input.body,
  })
  if (response.status !== 200) throw await sidecarError(response)
  return ProjectSourceDetail.assert(await response.json()).source
}

async function removeSource(projectId: string, sourceId: string): Promise<void> {
  await ensureOk(routes[':sourceId'].$delete({ param: { projectId, sourceId } }))
}

function ProjectSources({ project, onBack }: ProjectSourcesProps) {
  const titleId = useId()
  const nameId = useId()
  const textId = useId()
  const fileId = useId()

  const [sources, setSources] = useState<ProjectSourceMetadata[]>([])
  const [open, setOpen] = useState<ProjectSource | undefined>(undefined)
  const [form, setForm] = useState<FormMode | undefined>(undefined)
  const [name, setName] = useState('')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const [pendingRemove, setPendingRemove] = useState<
    ProjectSourceMetadata | ProjectSource | undefined
  >(undefined)

  const run = useCallback(async (work: () => Promise<void>): Promise<void> => {
    setBusy(true)
    setError(undefined)
    try {
      await work()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }, [])

  const loadList = useCallback(async () => {
    await run(async () => {
      setSources(await listSources(project.id))
    })
  }, [project.id, run])

  useEffect(() => {
    void loadList()
  }, [loadList])

  function beginCreate(): void {
    setName('')
    setText('')
    setForm({ kind: 'create' })
  }

  function beginRename(source: ProjectSource): void {
    setName(source.name)
    setText('')
    setForm({ kind: 'rename', source })
  }

  function beginReplace(source: ProjectSource): void {
    setName(source.name)
    setText(source.passages.map((p) => p.text).join(''))
    setForm({ kind: 'replace', source })
  }

  function finishMutation(source: ProjectSource): void {
    setSources((prev) => upsertSource(prev, source))
    setOpen(source)
    setForm(undefined)
  }

  /** Create or full replace (paste/file); rename stays on its own branch. */
  async function saveContent(body: ProjectSourceCreateBody): Promise<void> {
    if (!form || form.kind === 'rename') {
      return
    }
    if (form.kind === 'create') {
      finishMutation(await saveSource(project.id, { mode: 'create', body }))
      return
    }
    finishMutation(
      await saveSource(project.id, {
        mode: 'patch',
        sourceId: form.source.id,
        body,
      }),
    )
  }

  async function openSource(sourceId: string): Promise<void> {
    await run(async () => {
      setOpen(await getSource(project.id, sourceId))
      setForm(undefined)
    })
  }

  async function submitForm(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (!form || busy) {
      return
    }
    const trimmed = name.trim()
    if (!trimmed) {
      return
    }
    await run(async () => {
      if (form.kind === 'rename') {
        finishMutation(
          await saveSource(project.id, {
            mode: 'patch',
            sourceId: form.source.id,
            body: { name: trimmed },
          }),
        )
        return
      }
      await saveContent({ kind: 'text', name: trimmed, text })
    })
  }

  async function onFilePicked(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const input = event.target
    const file = input.files?.[0]
    input.value = ''
    if (!file || busy || !form || form.kind === 'rename') {
      return
    }
    // Hold the File only through this handler; read inside run so failures surface.
    await run(async () => {
      const body: ProjectSourceCreateBody = {
        kind: 'file',
        name: file.name,
        text: await file.text(),
      }
      await saveContent(body)
    })
  }

  async function confirmRemove(): Promise<void> {
    if (pendingRemove === undefined || busy) {
      return
    }
    const id = pendingRemove.id
    setPendingRemove(undefined)
    await run(async () => {
      await removeSource(project.id, id)
      setSources((prev) => prev.filter((row) => row.id !== id))
      if (open?.id === id) {
        setOpen(undefined)
      }
      setForm(undefined)
    })
  }

  const showList = form === undefined && open === undefined
  const formTitle =
    form?.kind === 'create' ? 'Add source' : form?.kind === 'rename' ? 'Rename' : 'Replace'

  return (
    <Card aria-labelledby={titleId} data-testid="project-sources">
      <CardHeader>
        <CardTitle>
          <h2 id={titleId}>Sources</h2>
        </CardTitle>
        <CardDescription>
          Text and markdown for {project.title}. Paste content or pick one .txt / .md file.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {error ? (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        ) : undefined}
        {error ? (
          <Button type="button" variant="secondary" disabled={busy} onClick={() => void loadList()}>
            Retry
          </Button>
        ) : undefined}

        {showList ? (
          <>
            <div className="flex flex-wrap gap-2">
              <Button type="button" disabled={busy} onClick={beginCreate}>
                Add source
              </Button>
              <Button type="button" variant="ghost" disabled={busy} onClick={onBack}>
                Back
              </Button>
            </div>
            {sources.length === 0 ? (
              <p className="text-muted-foreground">No sources yet.</p>
            ) : (
              <ul className="flex flex-col gap-1" aria-label="Source list">
                {sources.map((source) => (
                  <li key={source.id} className="flex min-w-0 items-center gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      className="min-w-0 flex-1 justify-start truncate"
                      disabled={busy}
                      onClick={() => {
                        void openSource(source.id)
                      }}
                    >
                      <span className="truncate">
                        {source.name} <span className="text-muted-foreground">({source.kind})</span>
                      </span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      disabled={busy}
                      aria-label={`Remove ${source.name}`}
                      onClick={() => setPendingRemove(source)}
                    >
                      <span aria-hidden="true">×</span>
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : undefined}

        {form ? (
          <form className="flex flex-col gap-3" onSubmit={(event) => void submitForm(event)}>
            <h3 className="text-base font-medium">{formTitle}</h3>
            <Field>
              <FieldLabel htmlFor={nameId}>Name</FieldLabel>
              <Input
                id={nameId}
                value={name}
                disabled={busy}
                onChange={(event) => setName(event.target.value)}
                required
                autoComplete="off"
              />
            </Field>
            {form.kind !== 'rename' ? (
              <>
                <Field>
                  <FieldLabel htmlFor={textId}>
                    {form.kind === 'replace' ? 'Replacement text' : 'Pasted text'}
                  </FieldLabel>
                  <Textarea
                    id={textId}
                    value={text}
                    disabled={busy}
                    onChange={(event) => setText(event.target.value)}
                    rows={8}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor={fileId}>
                    {form.kind === 'replace' ? 'Or replace from file' : 'Or choose a file'}
                  </FieldLabel>
                  <Input
                    id={fileId}
                    type="file"
                    accept={SOURCE_FILE_ACCEPT}
                    disabled={busy}
                    onChange={(event) => {
                      void onFilePicked(event)
                    }}
                  />
                </Field>
              </>
            ) : undefined}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={busy || name.trim().length === 0}>
                {form.kind === 'create'
                  ? 'Save pasted text'
                  : form.kind === 'rename'
                    ? 'Save name'
                    : 'Save replacement'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setForm(undefined)
                  if (form.kind !== 'create') {
                    setOpen(form.source)
                  }
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        ) : undefined}

        {open && !form ? (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-base font-medium">
                {open.name}{' '}
                <span className="text-sm font-normal text-muted-foreground">({open.kind})</span>
              </h3>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => beginRename(open)}
                >
                  Rename
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => beginReplace(open)}
                >
                  Replace
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={busy}
                  onClick={() => setPendingRemove(open)}
                >
                  Remove
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => setOpen(undefined)}
                >
                  Close
                </Button>
              </div>
            </div>
            <pre
              aria-label="Passages"
              className="overflow-x-auto whitespace-pre-wrap rounded-md border bg-muted/40 p-3 text-sm"
            >
              {open.passages.map((p) => p.text).join('')}
            </pre>
          </>
        ) : undefined}

        <AlertDialog
          open={pendingRemove !== undefined}
          onOpenChange={(next) => {
            if (!next) {
              setPendingRemove(undefined)
            }
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Remove source?</AlertDialogTitle>
              <AlertDialogDescription>
                {pendingRemove
                  ? `Remove “${pendingRemove.name}” from this project? This cannot be undone.`
                  : undefined}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                disabled={busy}
                onClick={() => {
                  void confirmRemove()
                }}
              >
                Remove
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardContent>
    </Card>
  )
}

export { ProjectSources }
export type { ProjectSourcesProps }
