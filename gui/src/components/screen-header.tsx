import { ShellSlot } from './shell-slots'
import { ViewHeader } from './view-header'
import type { ViewHeaderProps } from './view-header'

export function ScreenHeader(props: ViewHeaderProps) {
  return (
    <ShellSlot name="header">
      <ViewHeader {...props} />
    </ShellSlot>
  )
}
