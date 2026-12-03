import { Button } from '@moko/ui/components/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@moko/ui/components/empty'

const PAUSED_PREVIEW_CHARS = 140

interface StateProps {
  busy: boolean
  onStart: () => void
  onBack: () => void
}

export function IdleState({ busy, onStart }: Pick<StateProps, 'busy' | 'onStart'>) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>Ready for a fresh problem?</EmptyTitle>
        <EmptyDescription>
          Practice what you have been discussing in this chat. Write your reasoning, then submit to
          get feedback. The solution stays hidden until you submit or reveal it.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button type="button" disabled={busy} onClick={onStart}>
          Start a problem
        </Button>
      </EmptyContent>
    </Empty>
  )
}

export function SkippedState({ busy, onStart }: Pick<StateProps, 'busy' | 'onStart'>) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>Skipped</EmptyTitle>
        <EmptyDescription>Solution stays hidden.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button type="button" disabled={busy} onClick={onStart}>
          Start a problem
        </Button>
      </EmptyContent>
    </Empty>
  )
}

export function PausedState({
  busy,
  draft,
  onResume,
  onBack,
}: Pick<StateProps, 'busy' | 'onBack'> & { draft: string; onResume: () => void }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>Your draft is saved</EmptyTitle>
        <EmptyDescription>{draft.slice(0, PAUSED_PREVIEW_CHARS)}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <div className="flex gap-2">
          <Button type="button" disabled={busy} onClick={onResume}>
            Resume
          </Button>
          <Button type="button" variant="ghost" disabled={busy} onClick={onBack}>
            Back to chat
          </Button>
        </div>
      </EmptyContent>
    </Empty>
  )
}
