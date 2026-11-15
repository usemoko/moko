import { Workspace, type VariantProps } from './workspace'

export const focusModes = {
  name: 'Focus modes',
  note: 'Focus modes · explicit Reading, Split, and Tutoring presets instead of divider tuning.',
  component: (props: VariantProps) => (
    <Workspace
      {...props}
      config={{
        id: 'focus-modes',
        navWidth: 208,
        chatWidth: 440,
        collapseBelow: 1100,
        chatCollapsed: false,
        resizable: false,
        modes: true,
      }}
    />
  ),
}
