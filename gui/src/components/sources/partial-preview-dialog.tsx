import { Button } from '@moko/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@moko/ui/components/dialog'

import { InlineError } from '../inline-error'
import type { PartialPreviewApi } from './use-partial-preview'

interface PartialPreviewDialogProps {
  previewApi: PartialPreviewApi
  busy: boolean
  error: string | undefined
}

export function PartialPreviewDialog({ previewApi, busy, error }: PartialPreviewDialogProps) {
  const { preview } = previewApi
  const pages = preview?.unreadablePages ?? []
  const text = (preview?.passages ?? [])
    .map((p) => (p.page !== undefined ? `[p.${p.page}] ${p.text}` : p.text))
    .join('\n\n')

  return (
    <Dialog
      open={preview !== undefined}
      onOpenChange={(next) => {
        if (!next) void previewApi.handleCancel()
      }}
    >
      <DialogContent className="sm:max-w-lg" data-testid="pdf-partial-preview">
        <DialogHeader>
          <DialogTitle>Review partial PDF</DialogTitle>
          <DialogDescription>
            Some pages could not be read
            {pages.length > 0 ? `: ${pages.join(', ')}` : ''}. Keep the recovered text, or cancel.
          </DialogDescription>
        </DialogHeader>
        {error ? <InlineError message={error} /> : undefined}
        <pre
          aria-label="Preview passages"
          className="max-h-80 overflow-y-auto rounded-md bg-muted/40 p-3 text-ui whitespace-pre-wrap"
        >
          {text}
        </pre>
        <DialogFooter showCloseButton={false}>
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => void previewApi.handleCancel()}
          >
            Cancel
          </Button>
          <Button type="button" disabled={busy} onClick={() => void previewApi.handleConfirm()}>
            Keep what we read
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
