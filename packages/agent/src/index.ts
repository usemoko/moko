/**
 * UI-agnostic HTTP surface of the @moko/agent sidecar.
 *
 * The canonical entry point is the composition root
 * ({@link createAgentServer}): one process (or one test case) calls it
 * exactly once; services and environment are wired there →
 * `createAgentServices` → `createApp`. Re-exported here for entry points and
 * tests that import the package root.
 */
export { createAgentServer, createApp, GUI_WEBVIEW_ORIGINS } from './server.js'
export type { AgentApp } from './server.js'
export { createAgentServices, type AgentEnv, type AgentServices } from './services.js'
export {
  createSession,
  type ActiveModelSelection,
  type AgentSession,
  type ProviderAccount,
  type ProviderDescriptor,
  type ProviderModels,
  type ReLoginAccount,
  type TurnPreparation,
} from './session.js'
