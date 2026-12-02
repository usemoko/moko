import { Badge } from '@moko/ui/components/badge'
import { CircleCheck, CircleHelp, Lightbulb } from 'lucide-react'

const KINDS = {
  independent: { Icon: CircleCheck, label: 'Independent', className: '' },
  assisted: { Icon: Lightbulb, label: 'Assisted', className: 'border-warning/50 bg-warning/10' },
  uncertain: { Icon: CircleHelp, label: 'Uncertain', className: 'text-muted-foreground' },
} as const

export function ClassificationBadge({ kind }: { kind: 'independent' | 'assisted' | 'uncertain' }) {
  const { Icon, label, className } = KINDS[kind]
  return (
    <Badge variant="outline" className={className}>
      <Icon size={16} strokeWidth={1.5} aria-hidden="true" />
      {label}
    </Badge>
  )
}
