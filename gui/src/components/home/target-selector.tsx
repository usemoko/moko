import { Button } from '@moko/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@moko/ui/components/dropdown-menu'
import { Box, ChevronDown } from 'lucide-react'

import type { Project } from '../../lib/chat'

export function TargetSelector({
  projects,
  projectId,
  onSelect,
}: {
  projects: Project[]
  projectId?: string
  onSelect: (projectId?: string) => void
}) {
  const current = projects.find((p) => p.id === projectId)
  const handleStandalone = (): void => onSelect(undefined)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="sm" className="min-w-0 max-w-[45%]" />}
      >
        <Box
          className="shrink-0 text-muted-foreground"
          size={14}
          strokeWidth={1.5}
          aria-hidden="true"
        />
        <span className="truncate">{current ? `In ${current.title}` : 'Standalone'}</span>
        <ChevronDown
          className="shrink-0 text-muted-foreground"
          size={14}
          strokeWidth={1.5}
          aria-hidden="true"
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuItem onClick={handleStandalone}>Standalone</DropdownMenuItem>
        {projects.map((project) => (
          <DropdownMenuItem key={project.id} onClick={() => onSelect(project.id)}>
            {project.title}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
