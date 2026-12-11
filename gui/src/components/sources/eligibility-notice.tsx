import { Alert, AlertDescription } from '@moko/ui/components/alert'
import { Button } from '@moko/ui/components/button'
import { TriangleAlert } from 'lucide-react'

import { accountLabel, PROVIDER_LABELS } from '../../lib/agent-auth'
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
      ? 'Your selected account can’t read Project sources. Connect one that can to teach from them.'
      : `Your selected account can’t read Project sources. Switch to ${eligible
          .map(
            (account) =>
              `${accountLabel(account)} (${PROVIDER_LABELS[account.provider] ?? account.provider})`,
          )
          .join(', ')}.`
  return (
    <Alert
      variant="warning"
      data-testid="sources-eligibility-notice"
      className="flex items-center gap-3 px-3 py-2.5"
    >
      <TriangleAlert aria-hidden="true" className="shrink-0" />
      <AlertDescription className="min-w-0 flex-1 text-ui">{message}</AlertDescription>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        className="shrink-0"
        onClick={onSwitchAccount}
      >
        Manage accounts
      </Button>
    </Alert>
  )
}
