import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@moko/ui/components/alert-dialog'
import { Button } from '@moko/ui/components/button'

interface RevealDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onReveal: () => void
  onSolutionSeen: () => void
}

export function RevealDialog({ open, onOpenChange, onReveal, onSolutionSeen }: RevealDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Reveal the solution?</AlertDialogTitle>
          <AlertDialogDescription>This attempt won't count as independent.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <Button type="button" variant="outline" onClick={onReveal}>
            Reveal
          </Button>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Keep trying
          </Button>
        </AlertDialogFooter>
        <Button
          type="button"
          variant="link"
          className="justify-self-start px-0"
          onClick={onSolutionSeen}
        >
          I've already seen it elsewhere
        </Button>
      </AlertDialogContent>
    </AlertDialog>
  )
}
