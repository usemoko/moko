import { Workspace, type VariantProps } from './workspace'

export const readingFirst = {
  name: 'Reading-first',
  note: 'Reading-first · a quiet article, with outline and tutor independently tucked away.',
  component: (props: VariantProps) => (
    <Workspace
      {...props}
      config={{
        id: 'reading-first',
        navWidth: 216,
        chatWidth: 340,
        collapseBelow: 1280,
        chatCollapsed: true,
        resizable: false,
      }}
    />
  ),
}
