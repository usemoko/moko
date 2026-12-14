import { type } from 'arktype'

import { lazy } from './lazy.js'

const ToolchainLanguage = lazy(() => type("'python' | 'javascript'"))
type ToolchainLanguage = typeof ToolchainLanguage.infer

const DetectedToolchain = lazy(() =>
  type({
    '+': 'reject',
    language: ToolchainLanguage,
    command: 'string > 0',
    args: 'string[]',
    fileName: 'string > 0',
  }),
)
type DetectedToolchain = typeof DetectedToolchain.infer

const RunnerLocation = lazy(() => type("'local'"))
type RunnerLocation = typeof RunnerLocation.infer

const ExecutionSetup = lazy(() =>
  type({
    '+': 'reject',
    runnerLocation: RunnerLocation,
    consented: 'boolean',
    consentedAt: 'number.integer >= 0 | null',
    toolchains: DetectedToolchain.array(),
    detectedAt: 'number.integer >= 0 | null',
    complete: 'boolean',
  }),
)
type ExecutionSetup = typeof ExecutionSetup.infer

const ExecutionConsentUpdate = lazy(() => type({ '+': 'reject', consented: 'boolean' }))
type ExecutionConsentUpdate = typeof ExecutionConsentUpdate.infer

export {
  DetectedToolchain,
  ExecutionConsentUpdate,
  ExecutionSetup,
  RunnerLocation,
  ToolchainLanguage,
}
