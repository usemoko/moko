import { Alert, AlertDescription } from '@moko/ui/components/alert'
import { Button } from '@moko/ui/components/button'
import { CircleAlert } from 'lucide-react'

export function InlineError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Alert variant="destructive" role="alert">
      <CircleAlert size={16} strokeWidth={1.5} aria-hidden="true" />
      <AlertDescription>{message}</AlertDescription>
      {onRetry ? (
        <Button size="sm" variant="outline" onClick={onRetry}>
          Retry
        </Button>
      ) : null}
    </Alert>
  )
}
