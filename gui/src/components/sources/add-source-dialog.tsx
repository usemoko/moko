import { Button } from '@moko/ui/components/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@moko/ui/components/dialog'
import { Field, FieldLabel } from '@moko/ui/components/field'
import { Input } from '@moko/ui/components/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@moko/ui/components/tabs'
import { Textarea } from '@moko/ui/components/textarea'
import { useId } from 'react'
import type { FormEvent } from 'react'

import { InlineError } from '../inline-error'
import { SOURCE_FILE_ACCEPT } from './api'
import type { AddSourceApi, AddTab } from './use-add-source'

interface AddSourceDialogProps {
  add: AddSourceApi
  busy: boolean
  error: string | undefined
}

function submitWith(action: () => Promise<void>) {
  return (event: FormEvent): void => {
    event.preventDefault()
    void action()
  }
}

function FileTab({ add, busy }: { add: AddSourceApi; busy: boolean }) {
  const fileId = useId()
  const nameId = useId()
  return (
    <form className="flex flex-col gap-3" onSubmit={submitWith(add.handleSubmitFile)}>
      <Field>
        <FieldLabel htmlFor={fileId}>Choose a file</FieldLabel>
        <Input
          id={fileId}
          type="file"
          accept={SOURCE_FILE_ACCEPT}
          disabled={busy}
          onChange={(event) => add.setFile(event.target.files?.[0])}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={nameId}>Name (optional)</FieldLabel>
        <Input
          id={nameId}
          value={add.name}
          disabled={busy}
          onChange={(event) => add.setName(event.target.value)}
          autoComplete="off"
        />
      </Field>
      <Button type="submit" disabled={busy || add.file === undefined}>
        Add file
      </Button>
    </form>
  )
}

function LinkTab({ add, busy }: { add: AddSourceApi; busy: boolean }) {
  const urlId = useId()
  return (
    <form className="flex flex-col gap-3" onSubmit={submitWith(add.handleSubmitLink)}>
      <Field>
        <FieldLabel htmlFor={urlId}>Web page URL</FieldLabel>
        <Input
          id={urlId}
          type="url"
          value={add.url}
          disabled={busy}
          onChange={(event) => add.setUrl(event.target.value)}
          placeholder="https://"
          autoComplete="off"
        />
      </Field>
      <Button type="submit" disabled={busy || add.url.trim().length === 0}>
        Add from URL
      </Button>
    </form>
  )
}

function PasteTab({ add, busy }: { add: AddSourceApi; busy: boolean }) {
  const nameId = useId()
  const textId = useId()
  return (
    <form className="flex flex-col gap-3" onSubmit={submitWith(add.handleSubmitPaste)}>
      {add.urlRejected ? (
        <p data-testid="url-fallback-notice" className="text-ui text-muted-foreground">
          That link could not be added. Paste the text or upload a copy instead.
        </p>
      ) : undefined}
      <Field>
        <FieldLabel htmlFor={nameId}>Name</FieldLabel>
        <Input
          id={nameId}
          value={add.name}
          disabled={busy}
          onChange={(event) => add.setName(event.target.value)}
          autoComplete="off"
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={textId}>
          {add.urlRejected ? 'Paste the page text' : 'Pasted text'}
        </FieldLabel>
        <Textarea
          id={textId}
          value={add.text}
          disabled={busy}
          onChange={(event) => add.setText(event.target.value)}
          rows={8}
        />
      </Field>
      <Button type="submit" disabled={busy || add.name.trim().length === 0}>
        Save pasted text
      </Button>
    </form>
  )
}

export function AddSourceDialog({ add, busy, error }: AddSourceDialogProps) {
  return (
    <Dialog open={add.dialogOpen} onOpenChange={add.setDialogOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add source</DialogTitle>
        </DialogHeader>
        {error ? <InlineError message={error} /> : undefined}
        <Tabs value={add.tab} onValueChange={(value) => add.setTab(value as AddTab)}>
          <TabsList>
            <TabsTrigger value="file">File</TabsTrigger>
            <TabsTrigger value="link">Link</TabsTrigger>
            <TabsTrigger value="paste">Paste</TabsTrigger>
          </TabsList>
          <TabsContent value="file" className="pt-3">
            <FileTab add={add} busy={busy} />
          </TabsContent>
          <TabsContent value="link" className="pt-3">
            <LinkTab add={add} busy={busy} />
          </TabsContent>
          <TabsContent value="paste" className="pt-3">
            <PasteTab add={add} busy={busy} />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}
