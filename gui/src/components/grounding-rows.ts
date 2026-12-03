import type { ChatConfirmationRequiredPayload } from '@moko/agent-contract'

export function groundingDecisionCopy(payload: ChatConfirmationRequiredPayload): {
  title: string
  rows: { label: string; value: string }[]
  note: string
} {
  const reused = payload.dataKind === 'reused-attempts'
  const title = reused
    ? `Include your attempts from ${new Intl.ListFormat('en').format(payload.originProjects)}?`
    : `Use your Project sources with ${payload.recipient}?`
  const sent = reused
    ? 'Relevant problems, your responses, help received, feedback and corrections'
    : 'Short excerpts from your Project sources'
  return {
    title,
    rows: [
      { label: "What's sent", value: sent },
      { label: 'Sent to', value: payload.recipient },
      { label: 'Training', value: payload.trainingNote },
    ],
    note: "You'll only be asked once per Project and account.",
  }
}
