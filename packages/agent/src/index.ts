import { Hono } from 'hono'

export type AgentApp = Hono

/** UI-agnostic HTTP surface of the @moko/agent sidecar. */
export function createAgentApp(): AgentApp {
  const app = new Hono()

  app.get('/health', (c) => c.json({ ok: true }))

  return app
}
