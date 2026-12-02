import { Alert, AlertDescription } from '@moko/ui/components/alert'
import { Button } from '@moko/ui/components/button'

import { accountLabel } from '../../lib/agent-auth'
import type { ProviderAccount } from '../../lib/agent-auth'
import { useAgentAuthSnapshot } from '../use-agent-auth/snapshot'

function isEligible(account: ProviderAccount): boolean {
  return 'groundingEligible' in account && account.groundingEligible === true
}

export function EligibilityNotice({ onSwitchAccount }: { onSwitchAccount: () => void }) {
  const auth = useAgentAuthSnapshot()
  const selected =
    auth.selection == null
      ? undefined
      : auth.accounts.find(
          (account) =>
            account.provider === auth.selection?.provider && account.key === auth.selection.account,
        )
  if (selected === undefined || isEligible(selected)) return
  const eligible = auth.accounts.filter(isEligible)
  const message =
    eligible.length === 0
      ? 'The selected account cannot receive source excerpts. Connect Sign in with ChatGPT or a Kimi For Coding key to use grounding.'
      : `The selected account cannot receive source excerpts. Eligible accounts: ${eligible
          .map((account) => `${accountLabel(account)} (${account.provider})`)
          .join(', ')}.`
  return (
    <Alert variant="warning" data-testid="sources-eligibility-notice">
      <AlertDescription>{message}</AlertDescription>
      <Button type="button" size="sm" variant="outline" onClick={onSwitchAccount}>
        Switch account
      </Button>
    </Alert>
  )
}
