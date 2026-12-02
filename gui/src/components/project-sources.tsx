import type {
  ProjectSource,
  ProjectSourceCreateBody,
  ProjectSourceMetadata,
  ProjectSourcePartialPreview,
  ProjectSourcePatchBody,
} from '@moko/agent-contract/project-sources'
import {
  ProjectSourceDetail,
  ProjectSourceListResponse,
  ProjectSourcePartialPreview as ProjectSourcePartialPreviewSchema,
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
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'

import { accountLabel, type ProviderAccount } from '../lib/agent-auth'
import { agentClient, ensureOk, sidecarError } from '../lib/agent-client'
import type { Project } from '../lib/chat'
import { useAgentAuthSnapshot } from './use-agent-auth/snapshot'

interface ProjectSourcesProps {
  project: Project
  onBack: () => void
}

type FormMode =
  | { kind: 'create' }
  | { kind: 'rename'; source: ProjectSource }
  | { kind: 'replace'; source: ProjectSource }

/** PDF create body (optional replaceSourceId for in-place replace). */
type PdfSourceBody = Extract<ProjectSourceCreateBody, { kind: 'pdf' }>

const SOURCE_FILE_ACCEPT = '.txt,.md,.markdown,.pdf,text/plain,text/markdown,application/pdf'

const routes = agentClient.projects[':projectId'].sources

function metaOf(source: ProjectSource): ProjectSourceMetadata {
  const { id, name, kind, originUrl, fetchedAt, unreadablePages } = source
  return {
    id,
    name,
    kind,
    ...(originUrl === undefined ? {} : { originUrl }),
    ...(fetchedAt === undefined ? {} : { fetchedAt }),
    ...(unreadablePages === undefined ? {} : { unreadablePages }),
  }
}

function upsertSource(
  list: ProjectSourceMetadata[],
  source: ProjectSource,
): ProjectSourceMetadata[] {
  const row = metaOf(source)
  const index = list.findIndex((item) => item.id === row.id)
  if (index < 0) {
    return [...list, row]
  }
  return list.map((item, i) => (i === index ? row : item))
}

function isPartialPreview(value: unknown): value is ProjectSourcePartialPreview {
  return !!value && typeof value === 'object' && 'previewId' in value && !('source' in value)
}

async function listSources(projectId: string): Promise<ProjectSourceMetadata[]> {
  const response = await routes.$get({ param: { projectId } })
  if (response.status !== 200) throw await sidecarError(response)
  return ProjectSourceListResponse.assert(await response.json()).sources
}

async function getSource(projectId: string, sourceId: string): Promise<ProjectSource> {
  const response = await routes[':sourceId'].$get({ param: { projectId, sourceId } })
  if (response.status !== 200) throw await sidecarError(response)
  return ProjectSourceDetail.assert(await response.json()).source
}

/** 201 always detail; 200 may be detail (replace) or PDF preview. */
function decodeSourceOrPreview(
  status: number,
  json: unknown,
):
  | { kind: 'source'; source: ProjectSource }
  | { kind: 'preview'; preview: ProjectSourcePartialPreview } {
  if (status === 201) {
    return { kind: 'source', source: ProjectSourceDetail.assert(json).source }
  }
  if (status === 200 && isPartialPreview(json)) {
    return { kind: 'preview', preview: ProjectSourcePartialPreviewSchema.assert(json) }
  }
  if (status === 200) {
    return { kind: 'source', source: ProjectSourceDetail.assert(json).source }
  }
  throw new Error(`unexpected source response: ${status}`)
}

async function createSource(
  projectId: string,
  body: ProjectSourceCreateBody,
): Promise<
  | { kind: 'source'; source: ProjectSource }
  | { kind: 'preview'; preview: ProjectSourcePartialPreview }
> {
  const response = await routes.$post({ param: { projectId }, json: body })
  if (response.status !== 200 && response.status !== 201) {
    throw await sidecarError(response)
  }
  return decodeSourceOrPreview(response.status, await response.json())
}

async function patchSource(
  projectId: string,
  sourceId: string,
  body: ProjectSourcePatchBody,
): Promise<ProjectSource> {
  const response = await routes[':sourceId'].$patch({
    param: { projectId, sourceId },
    json: body,
  })
  if (response.status !== 200) throw await sidecarError(response)
  return ProjectSourceDetail.assert(await response.json()).source
}

async function confirmPreview(
  projectId: string,
  previewId: string,
  replaceSourceId?: string,
): Promise<ProjectSource> {
  const response = await routes.preview.$post({
    param: { projectId },
    json: replaceSourceId === undefined ? { previewId } : { previewId, replaceSourceId },
  })
  // Create path → 201; replace path → 200 (201 also accepted).
  if (response.status !== 200 && response.status !== 201) {
    throw await sidecarError(response)
  }
  return ProjectSourceDetail.assert(await response.json()).source
}

async function discardPreview(projectId: string, previewId: string): Promise<void> {
  await ensureOk(routes.preview[':previewId'].$delete({ param: { projectId, previewId } }))
}

async function refreshUrlSource(projectId: string, sourceId: string): Promise<ProjectSource> {
  const response = await routes[':sourceId'].refresh.$post({
    param: { projectId, sourceId },
  })
  if (response.status !== 200) throw await sidecarError(response)
  return ProjectSourceDetail.assert(await response.json()).source
}

async function removeSource(projectId: string, sourceId: string): Promise<void> {
  await ensureOk(routes[':sourceId'].$delete({ param: { projectId, sourceId } }))
}

async function fileToBase64(file: File): Promise<string> {
  const buffer = await file.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!)
  }
  return btoa(binary)
}

function accountIsGroundingEligible(account: ProviderAccount): boolean {
  return 'groundingEligible' in account && account.groundingEligible === true
}

function ProjectSources({ project, onBack }: ProjectSourcesProps) {
  const titleId = useId()
  const nameId = useId()
  const textId = useId()
  const fileId = useId()
  const urlId = useId()
  const auth = useAgentAuthSnapshot()

  const [sources, setSources] = useState<ProjectSourceMetadata[]>([])
  const [open, setOpen] = useState<ProjectSource | undefined>(undefined)
  const [form, setForm] = useState<FormMode | undefined>(undefined)
  const [preview, setPreview] = useState<ProjectSourcePartialPreview | undefined>(undefined)
  /** When preview came from PDF replace, confirm must pass this id. */
  const [previewReplaceSourceId, setPreviewReplaceSourceId] = useState<string | undefined>(
    undefined,
  )
  const [name, setName] = useState('')
  const [text, setText] = useState('')
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const [urlRejected, setUrlRejected] = useState(false)
  const [pendingRemove, setPendingRemove] = useState<
    ProjectSourceMetadata | ProjectSource | undefined
  >(undefined)

  const previewRef = useRef<ProjectSourcePartialPreview | undefined>(undefined)

  useEffect(() => {
    previewRef.current = preview
  }, [preview])

  useEffect(
    () => () => {
      const pending = previewRef.current
      previewRef.current = undefined
      if (pending !== undefined) {
        void discardPreview(project.id, pending.previewId).catch(() => {})
      }
    },
    [project.id],
  )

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
    setUrl('')
    setUrlRejected(false)
    setPreview(undefined)
    setPreviewReplaceSourceId(undefined)
    setForm({ kind: 'create' })
  }

  function beginRename(source: ProjectSource): void {
    setName(source.name)
    setText('')
    setUrl('')
    setUrlRejected(false)
    setForm({ kind: 'rename', source })
  }

  function beginReplace(source: ProjectSource): void {
    setName(source.name)
    // Do not prefill a truncated body when solution passages are withheld.
    setText(source.passagesWithheld === true ? '' : source.passages.map((p) => p.text).join(''))
    setUrl('')
    setUrlRejected(false)
    setForm({ kind: 'replace', source })
  }

  function finishMutation(source: ProjectSource): void {
    setSources((prev) => upsertSource(prev, source))
    setOpen(source)
    setForm(undefined)
    setPreview(undefined)
    setPreviewReplaceSourceId(undefined)
    setUrlRejected(false)
  }

  async function applyCreateResult(
    result:
      | { kind: 'source'; source: ProjectSource }
      | { kind: 'preview'; preview: ProjectSourcePartialPreview },
    replaceSourceId?: string,
  ): Promise<void> {
    if (result.kind === 'preview') {
      setPreview(result.preview)
      setPreviewReplaceSourceId(replaceSourceId)
      setForm(undefined)
      return
    }
    finishMutation(result.source)
  }

  async function openSource(sourceId: string): Promise<void> {
    await run(async () => {
      setOpen(await getSource(project.id, sourceId))
      setForm(undefined)
      setPreview(undefined)
      setPreviewReplaceSourceId(undefined)
    })
  }

  async function submitForm(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (!form || busy) {
      return
    }
    const trimmedName = name.trim()
    const trimmedUrl = url.trim()
    if (form.kind === 'create' && trimmedUrl) {
      await run(async () => {
        try {
          setUrlRejected(false)
          await applyCreateResult(await createSource(project.id, { kind: 'url', url: trimmedUrl }))
        } catch (caught) {
          setUrlRejected(true)
          throw caught
        }
      })
      return
    }
    if (!trimmedName) {
      return
    }
    await run(async () => {
      if (form.kind === 'rename') {
        finishMutation(await patchSource(project.id, form.source.id, { name: trimmedName }))
        return
      }
      const body = {
        kind: 'text' as const,
        name: trimmedName,
        text,
      } satisfies Extract<ProjectSourceCreateBody, { kind: 'text' }>
      if (form.kind === 'create') {
        await applyCreateResult(await createSource(project.id, body))
        return
      }
      finishMutation(await patchSource(project.id, form.source.id, body))
    })
  }

  async function onFilePicked(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const input = event.target
    const file = input.files?.[0]
    input.value = ''
    if (!file || busy || !form || form.kind === 'rename') {
      return
    }
    await run(async () => {
      setUrlRejected(false)
      if (file.type === 'application/pdf' || /\.pdf$/iu.test(file.name)) {
        const replaceSourceId = form.kind === 'replace' ? form.source.id : undefined
        const dataBase64 = await fileToBase64(file)
        const body: PdfSourceBody =
          replaceSourceId === undefined
            ? { kind: 'pdf', name: file.name, dataBase64 }
            : { kind: 'pdf', name: file.name, dataBase64, replaceSourceId }
        // Create and replace both POST …/sources (replace sets replaceSourceId).
        await applyCreateResult(await createSource(project.id, body), replaceSourceId)
        return
      }
      const body = {
        kind: 'file' as const,
        name: file.name,
        text: await file.text(),
      } satisfies Extract<ProjectSourceCreateBody, { kind: 'file' }>
      if (form.kind === 'create') {
        await applyCreateResult(await createSource(project.id, body))
        return
      }
      finishMutation(await patchSource(project.id, form.source.id, body))
    })
  }

  async function confirmPartialPreview(): Promise<void> {
    if (!preview || busy) {
      return
    }
    const previewId = preview.previewId
    const replaceSourceId = previewReplaceSourceId
    await run(async () => {
      finishMutation(await confirmPreview(project.id, previewId, replaceSourceId))
    })
  }

  async function cancelPartialPreview(): Promise<void> {
    if (!preview || busy) {
      return
    }
    const previewId = preview.previewId
    await run(async () => {
      await discardPreview(project.id, previewId)
      setPreview(undefined)
      setPreviewReplaceSourceId(undefined)
    })
  }

  async function onRefreshUrl(): Promise<void> {
    if (!open || open.kind !== 'url' || busy) {
      return
    }
    await run(async () => {
      finishMutation(await refreshUrlSource(project.id, open.id))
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

  const showList = form === undefined && open === undefined && preview === undefined
  const formTitle =
    form?.kind === 'create' ? 'Add source' : form?.kind === 'rename' ? 'Rename' : 'Replace'

  const selectedAccount =
    auth.selection == null
      ? undefined
      : auth.accounts.find(
          (account) =>
            account.provider === auth.selection?.provider && account.key === auth.selection.account,
        )
  const eligibleAccounts = auth.accounts.filter((account) => accountIsGroundingEligible(account))
  const selectedIneligible =
    selectedAccount !== undefined && !accountIsGroundingEligible(selectedAccount)

  return (
    <Card aria-labelledby={titleId} data-testid="project-sources">
      <CardHeader>
        <CardTitle>
          <h2 id={titleId}>Sources</h2>
        </CardTitle>
        <CardDescription>
          Text, markdown, PDF, or a public web page for {project.title}. Paste, pick a file, or
          fetch a URL. Linked pages refresh only when you ask.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {selectedIneligible ? (
          <p data-testid="sources-eligibility-notice" className="text-sm">
            {eligibleAccounts.length === 0
              ? 'The selected account cannot receive source excerpts. Connect Sign in with ChatGPT or a Kimi For Coding key to use grounding.'
              : `The selected account cannot receive source excerpts. Eligible accounts: ${eligibleAccounts
                  .map((account) => `${accountLabel(account)} (${account.provider})`)
                  .join(', ')}.`}
          </p>
        ) : undefined}

        {error ? (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        ) : undefined}
        {error && showList ? (
          <Button type="button" variant="secondary" disabled={busy} onClick={() => void loadList()}>
            Retry
          </Button>
        ) : undefined}
        {urlRejected ? (
          <p data-testid="url-fallback-notice" className="text-sm text-muted-foreground">
            That link could not be added. Paste the text or upload a copy instead.
          </p>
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
            {form.kind === 'create' ? (
              <Field>
                <FieldLabel htmlFor={urlId}>Web page URL</FieldLabel>
                <Input
                  id={urlId}
                  type="url"
                  value={url}
                  disabled={busy}
                  onChange={(event) => {
                    const next = event.target.value
                    setUrl(next)
                    if (next.trim().length > 0) {
                      setUrlRejected(false)
                    }
                  }}
                  placeholder="https://"
                  autoComplete="off"
                />
              </Field>
            ) : undefined}
            <Field>
              <FieldLabel htmlFor={nameId}>Name</FieldLabel>
              <Input
                id={nameId}
                value={name}
                disabled={busy || (form.kind === 'create' && url.trim().length > 0)}
                onChange={(event) => setName(event.target.value)}
                required={form.kind !== 'create' || url.trim().length === 0}
                autoComplete="off"
              />
            </Field>
            {form.kind !== 'rename' ? (
              <>
                <Field>
                  <FieldLabel htmlFor={textId}>
                    {form.kind === 'replace'
                      ? 'Replacement text'
                      : urlRejected
                        ? 'Paste the page text'
                        : 'Pasted text'}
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
                    {form.kind === 'replace'
                      ? 'Or replace from file'
                      : urlRejected
                        ? 'Or upload a copy'
                        : 'Or choose a file'}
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
              <Button
                type="submit"
                disabled={
                  busy ||
                  (form.kind === 'create' && url.trim().length === 0 && name.trim().length === 0) ||
                  (form.kind !== 'create' && name.trim().length === 0)
                }
              >
                {form.kind === 'create'
                  ? url.trim().length > 0
                    ? 'Add from URL'
                    : 'Save pasted text'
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
                  setUrlRejected(false)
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

        {preview ? (
          <div className="flex flex-col gap-3" data-testid="pdf-partial-preview">
            <h3 className="text-base font-medium">Review partial PDF</h3>
            <p className="text-sm text-muted-foreground">
              Some pages could not be read
              {preview.unreadablePages.length > 0 ? `: ${preview.unreadablePages.join(', ')}` : ''}.
              Confirm to add the recovered text, or cancel.
            </p>
            <pre
              aria-label="Preview passages"
              className="overflow-x-auto whitespace-pre-wrap rounded-md border bg-muted/40 p-3 text-sm"
            >
              {preview.passages
                .map((p) => (p.page !== undefined ? `[p.${p.page}] ${p.text}` : p.text))
                .join('\n\n')}
            </pre>
            <div className="flex flex-wrap gap-2">
              <Button type="button" disabled={busy} onClick={() => void confirmPartialPreview()}>
                Confirm partial source
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => void cancelPartialPreview()}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : undefined}

        {open && !form && !preview ? (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-base font-medium">
                {open.name}{' '}
                <span className="text-sm font-normal text-muted-foreground">({open.kind})</span>
              </h3>
              <div className="flex flex-wrap gap-2">
                {open.kind === 'url' ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void onRefreshUrl()}
                  >
                    Refresh
                  </Button>
                ) : undefined}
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
            {open.originUrl ? (
              <p className="text-sm text-muted-foreground break-all">
                {open.originUrl}
                {typeof open.fetchedAt === 'number'
                  ? ` · fetched ${new Date(open.fetchedAt).toLocaleString()}`
                  : ''}
              </p>
            ) : undefined}
            {open.unreadablePages && open.unreadablePages.length > 0 ? (
              <p className="text-sm text-muted-foreground">
                Unreadable pages: {open.unreadablePages.join(', ')}
              </p>
            ) : undefined}
            {open.passagesWithheld === true ? (
              <p className="text-sm text-muted-foreground" data-testid="passages-withheld">
                Some passages are withheld until you submit or reveal the active practice problem.
              </p>
            ) : undefined}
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
