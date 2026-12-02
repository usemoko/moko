import { Button } from '@moko/ui/components/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@moko/ui/components/dialog'
import { Field, FieldLabel } from '@moko/ui/components/field'
import { Input } from '@moko/ui/components/input'
import { Textarea } from '@moko/ui/components/textarea'
import { useId } from 'react'
import type { FormEvent } from 'react'

import { InlineError } from '../inline-error'
import { SOURCE_FILE_ACCEPT } from './api'
import type { useReplace } from './use-row-actions'

interface ReplaceDialogProps {
  replace: ReturnType<typeof useReplace>
  busy: boolean
  error: string | undefined
}

export function ReplaceDialog({ replace, busy, error }: ReplaceDialogProps) {
  const nameId = useId()
  const textId = useId()
  const fileId = useId()

  const handleSubmit = (event: FormEvent): void => {
    event.preventDefault()
    void replace.handleSubmitText()
  }

  return (
    <Dialog open={replace.target !== undefined} onOpenChange={replace.handleClose}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Replace source</DialogTitle>
        </DialogHeader>
        {error ? <InlineError message={error} /> : undefined}
        <form className="flex flex-col gap-3" onSubmit={handleSubmit}>
          <Field>
            <FieldLabel htmlFor={nameId}>Name</FieldLabel>
            <Input
              id={nameId}
              value={replace.name}
              disabled={busy}
              onChange={(event) => replace.setName(event.target.value)}
              autoComplete="off"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={textId}>Replacement text</FieldLabel>
            <Textarea
              id={textId}
              value={replace.text}
              disabled={busy}
              onChange={(event) => replace.setText(event.target.value)}
              rows={8}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={fileId}>Or replace from file</FieldLabel>
            <Input
              id={fileId}
              type="file"
              accept={SOURCE_FILE_ACCEPT}
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) void replace.handleFile(file)
              }}
            />
          </Field>
          <Button type="submit" disabled={busy || replace.name.trim().length === 0}>
            Save replacement
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
