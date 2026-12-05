import { Button } from '@moko/ui/components/button'

import { TeachingCue } from './teaching-cue'

function GeneratedPolicyCue({ onOpenPolicy }: { onOpenPolicy?: () => void }) {
  return (
    <TeachingCue
      role="status"
      label="Teaching policy set"
      {...(onOpenPolicy === undefined
        ? {}
        : {
            action: (
              <Button type="button" variant="ghost" size="xs" onClick={onOpenPolicy}>
                See why
              </Button>
            ),
          })}
    >
      <span>Moko set where teaching starts here from what it could cite.</span>
    </TeachingCue>
  )
}

export { GeneratedPolicyCue }
