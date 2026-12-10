import type { ExecutionSetup } from '@moko/agent-contract/execution-setup'
import type { ExecutionSetupStore } from '@moko/learning'

import { detectToolchains } from './code-runner.js'
import type { RunnerSetup, Toolchain } from './code-runner.js'

type DetectToolchains = () => Promise<Toolchain[]>

interface ExecutionSetupService {
  read: () => ExecutionSetup
  isComplete: () => boolean
  runnerSetup: () => RunnerSetup
  detect: () => Promise<ExecutionSetup>
  setConsent: (consented: boolean) => ExecutionSetup
}

function createExecutionSetup(
  store: ExecutionSetupStore,
  detect: DetectToolchains = detectToolchains,
): ExecutionSetupService {
  return {
    read: store.read,
    isComplete: () => store.read().complete,
    runnerSetup: () => {
      const setup = store.read()
      return { consented: setup.consented, toolchains: setup.toolchains }
    },
    detect: async () => store.recordToolchains(await detect()),
    setConsent: store.setConsent,
  }
}

export { createExecutionSetup }
export type { DetectToolchains, ExecutionSetupService }
