import { Workspace, type VariantProps } from './workspace'

export const balanced = {
  name: 'Balanced',
  note: 'Balanced · keep the map, reading, and tutoring in view; drag either divider.',
  component: (props: VariantProps) => (
    <Workspace
      {...props}
      config={{
        id: 'balanced',
        navWidth: 236,
        chatWidth: 340,
        collapseBelow: 1100,
        chatCollapsed: false,
        resizable: true,
      }}
    />
  ),
}
