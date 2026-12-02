import { accountLabel } from '../../lib/agent-auth'
import type { AgentAuthState } from '../../lib/agent-auth'
import { DecisionCard } from '../decision-card'
import { groundingDecisionCopy } from '../grounding-rows'
import { isFeedbackBody, isSelectedAccount } from './grounding'
import type { GroundingPrompt } from './grounding'

export interface GroundingDecisionProps {
  prompt: GroundingPrompt
  auth: AgentAuthState
  busy: boolean
  confirming: boolean
  canUseProvider: boolean
  onConfirm: () => void
  onGeneralHelp: () => void
}

function UnavailableAccounts({
  accounts,
}: {
  accounts: Extract<GroundingPrompt, { kind: 'unavailable' }>['payload']['eligibleAccounts']
}) {
  if (accounts.length === 0) {
    return <p className="text-meta">No eligible accounts are connected right now.</p>
  }
  return (
    <div className="flex flex-col gap-1">
      <p className="text-meta">
        Eligible connected accounts (switch in the model picker if you want grounded help):
      </p>
      <ul className="text-ui">
        {accounts.map((account) => (
          <li key={`${account.provider}:${account.key}`}>{accountLabel(account)}</li>
        ))}
      </ul>
    </div>
  )
}

function UnavailableDecision(props: GroundingDecisionProps) {
  const { prompt } = props
  if (prompt.kind !== 'unavailable') {
    return
  }
  const feedback = isFeedbackBody(prompt.body)
  return (
    <div role="region" aria-label="Grounding unavailable">
      <DecisionCard
        title="This account can't receive source excerpts"
        primary={{
          label: 'Answer without sources',
          onClick: props.onGeneralHelp,
          disabled: feedback || props.busy || !props.canUseProvider,
          disabledReason: feedback ? 'Switch to an eligible account to get feedback' : undefined,
        }}
      >
        <UnavailableAccounts accounts={prompt.payload.eligibleAccounts} />
      </DecisionCard>
    </div>
  )
}

function ConfirmationDecision(props: GroundingDecisionProps) {
  const { prompt, auth } = props
  if (prompt.kind !== 'confirmation') {
    return
  }
  const { payload } = prompt
  const copy = groundingDecisionCopy(payload)
  const matches = isSelectedAccount(auth, payload)
  const label =
    payload.dataKind === 'reused-attempts' ? 'Reuse confirmation' : 'Grounding confirmation'
  const secondary = isFeedbackBody(prompt.body)
    ? undefined
    : {
        label: 'Answer without sources',
        onClick: props.onGeneralHelp,
        disabled: props.busy || props.confirming || !props.canUseProvider,
      }
  return (
    <div role="region" aria-label={label}>
      <DecisionCard
        title={copy.title}
        rows={copy.rows}
        note={copy.note}
        primary={{
          label: 'Use sources and send',
          onClick: props.onConfirm,
          disabled: props.busy || props.confirming || !matches,
          disabledReason: matches ? undefined : `Switch back to ${payload.recipient} to confirm`,
        }}
        secondary={secondary}
      />
    </div>
  )
}

export function GroundingDecision(props: GroundingDecisionProps) {
  return props.prompt.kind === 'confirmation' ? (
    <ConfirmationDecision {...props} />
  ) : (
    <UnavailableDecision {...props} />
  )
}
