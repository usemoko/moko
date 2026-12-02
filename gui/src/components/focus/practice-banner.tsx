import { Alert, AlertAction, AlertDescription, AlertTitle } from '@moko/ui/components/alert'
import { Button } from '@moko/ui/components/button'
import { CircleAlert } from 'lucide-react'

export function PracticeBanner({ onReturn }: { onReturn: () => void }) {
  return (
    <Alert variant="warning">
      <CircleAlert size={16} strokeWidth={1.5} aria-hidden="true" />
      <AlertTitle>Practice in progress</AlertTitle>
      <AlertDescription>Return to your problem to keep your draft.</AlertDescription>
      <AlertAction>
        <Button type="button" size="sm" variant="outline" onClick={onReturn}>
          Return to problem
        </Button>
      </AlertAction>
    </Alert>
  )
}
