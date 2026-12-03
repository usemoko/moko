import type { ProjectSourceMetadata } from '@moko/agent-contract/project-sources'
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

interface DeleteSourceDialogProps {
  source: ProjectSourceMetadata | undefined
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}

export function DeleteSourceDialog({ source, busy, onCancel, onConfirm }: DeleteSourceDialogProps) {
  return (
    <AlertDialog
      open={source !== undefined}
      onOpenChange={(next) => {
        if (!next) onCancel()
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete source?</AlertDialogTitle>
          <AlertDialogDescription>
            {source
              ? `Delete “${source.name}” from this project? This cannot be undone.`
              : undefined}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={busy} onClick={onConfirm}>
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
