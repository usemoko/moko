import { Button } from '@moko/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@moko/ui/components/dropdown-menu'
import { Ellipsis } from 'lucide-react'

interface ProjectHeaderActionsProps {
  onSources: () => void
  onPolicy: () => void
  onEditGoal: () => void
  onDelete: () => void
  onSetDirection?: () => void
  setDirectionLabel?: string
}

export function ProjectHeaderActions({
  onSources,
  onPolicy,
  onEditGoal,
  onDelete,
  onSetDirection,
  setDirectionLabel = 'Set a direction',
}: ProjectHeaderActionsProps) {
  return (
    <div className="flex items-center gap-1">
      <Button type="button" variant="ghost" size="sm" onClick={onSources}>
        Sources
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={onPolicy}>
        Teaching policy
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button type="button" variant="ghost" size="icon" aria-label="Project actions" />}
        >
          <Ellipsis size={16} strokeWidth={1.5} aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={onEditGoal}>Edit goal</DropdownMenuItem>
          {onSetDirection === undefined ? undefined : (
            <DropdownMenuItem onClick={onSetDirection}>{setDirectionLabel}</DropdownMenuItem>
          )}
          <DropdownMenuItem variant="destructive" onClick={onDelete}>
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
