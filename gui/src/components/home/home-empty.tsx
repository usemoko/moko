import { Button } from '@moko/ui/components/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@moko/ui/components/empty'

import { useWorkspace } from '../../lib/workspace'

export function HomeEmpty() {
  const { openProjectDialog } = useWorkspace()
  const handleNew = (): void => openProjectDialog(null)
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>Start learning</EmptyTitle>
        <EmptyDescription>
          Ask a question, or create a Project to track progress toward a goal.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button onClick={handleNew}>New Project</Button>
      </EmptyContent>
    </Empty>
  )
}
