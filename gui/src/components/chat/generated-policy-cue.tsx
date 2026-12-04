import { Button } from '@moko/ui/components/button'

function GeneratedPolicyCue({ onOpenPolicy }: { onOpenPolicy?: () => void }) {
  return (
    <div
      role="status"
      aria-label="Teaching policy set"
      className="flex flex-wrap items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-meta text-muted-foreground"
    >
      <span>Moko set where teaching starts here from what it could cite.</span>
      {onOpenPolicy === undefined ? undefined : (
        <Button type="button" variant="ghost" size="xs" onClick={onOpenPolicy}>
          See why
        </Button>
      )}
    </div>
  )
}

export { GeneratedPolicyCue }
