import { ContextPanel } from '../context-panel'
import { FocusAttemptInspectView } from '../focus-attempt-inspect-view'
import { InlineError } from '../inline-error'
import { ShellSlot } from '../shell-slots'
import type { AttemptInspection } from './use-attempt-inspection'

function PanelBody({ inspection }: { inspection: AttemptInspection }) {
  if (inspection.error !== undefined) {
    return <InlineError message={inspection.error} />
  }
  if (inspection.attempt === undefined) {
    return (
      <p role="status" className="text-meta">
        Loading attempt…
      </p>
    )
  }
  return (
    <FocusAttemptInspectView attempt={inspection.attempt} originProjectLabel={inspection.origin} />
  )
}

export function AttemptInspectPanel({
  inspection,
  onClose,
}: {
  inspection: AttemptInspection | undefined
  onClose: () => void
}) {
  return (
    <ShellSlot name="panel">
      <ContextPanel
        open={inspection !== undefined}
        title={inspection ? `Attempt ${inspection.ordinal}` : 'Attempt'}
        onClose={onClose}
      >
        {inspection ? <PanelBody inspection={inspection} /> : undefined}
      </ContextPanel>
    </ShellSlot>
  )
}
