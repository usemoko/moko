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

export interface DeleteTarget {
  kind: 'chat' | 'project'
  id: string
  title: string
}

interface DeleteConfirmProps {
  target?: DeleteTarget
  onCancel: () => void
  onConfirm: (target: DeleteTarget) => void
}

const COPY = {
  chat: {
    title: 'Delete chat?',
    description: (title: string) => `Delete “${title}” and its messages? This cannot be undone.`,
    action: 'Delete chat',
  },
  project: {
    title: 'Delete project?',
    description: (title: string) =>
      `Delete “${title}” and all of its chats? This cannot be undone.`,
    action: 'Delete project',
  },
} as const

export function DeleteConfirm({ target, onCancel, onConfirm }: DeleteConfirmProps) {
  const copy = COPY[target?.kind ?? 'chat']
  const handleOpenChange = (open: boolean): void => {
    if (!open) {
      onCancel()
    }
  }
  const handleConfirm = (): void => {
    if (target) {
      onConfirm(target)
    }
  }
  return (
    <AlertDialog open={target !== undefined} onOpenChange={handleOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{copy.title}</AlertDialogTitle>
          <AlertDialogDescription>
            {target ? copy.description(target.title) : undefined}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={handleConfirm}>
            {copy.action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
