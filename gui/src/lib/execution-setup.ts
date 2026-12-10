import { ExecutionSetup } from '@moko/agent-contract/execution-setup'

import { agentClient, readChecked } from './agent-client'

const LANGUAGE_LABELS: Record<ExecutionSetup['toolchains'][number]['language'], string> = {
  python: 'Python',
  javascript: 'JavaScript',
}

function getExecutionSetup(): Promise<ExecutionSetup> {
  return readChecked(agentClient['execution-setup'].$get(), ExecutionSetup)
}

function detectToolchains(): Promise<ExecutionSetup> {
  return readChecked(agentClient['execution-setup'].detect.$post(), ExecutionSetup)
}

function setExecutionConsent(consented: boolean): Promise<ExecutionSetup> {
  return readChecked(
    agentClient['execution-setup'].consent.$put({ json: { consented } }),
    ExecutionSetup,
  )
}

export { LANGUAGE_LABELS, detectToolchains, getExecutionSetup, setExecutionConsent }
