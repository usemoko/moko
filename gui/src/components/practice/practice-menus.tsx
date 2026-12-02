import { Button } from '@moko/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@moko/ui/components/dropdown-menu'
import { Ellipsis } from 'lucide-react'

interface MenuProps {
  disabled: boolean
}

export function HelpMenu({ disabled, onHelp }: MenuProps & { onHelp: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button type="button" variant="secondary" disabled={disabled} />}
      >
        Get help
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuItem className="flex-col items-start gap-0" onClick={onHelp}>
          <span>Clarify the question</span>
          <span className="text-meta text-muted-foreground">Doesn't affect your attempt</span>
        </DropdownMenuItem>
        <DropdownMenuItem className="flex-col items-start gap-0" onClick={onHelp}>
          <span>Give me a hint</span>
          <span className="text-meta text-warning">Marks this attempt as assisted</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function MoreMenu({
  disabled,
  onReveal,
  onSkip,
}: MenuProps & { onReveal: () => void; onSkip: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={disabled}
            aria-label="More practice actions"
          />
        }
      >
        <Ellipsis size={16} strokeWidth={1.5} aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuItem onClick={onReveal}>Reveal solution</DropdownMenuItem>
        <DropdownMenuItem onClick={onSkip}>Skip this problem</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
