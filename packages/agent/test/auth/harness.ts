import { request } from 'node:http'

import { afterEach, vi } from 'vite-plus/test'

import { createAgentServer } from '../../src/index'
import type { AgentApp } from '../../src/index'
import {
  bootstrapResponse,
  completePasteLogin,
  createTempCredentialStore,
  mockAnthropicEndpoints,
  tokenResponse,
} from '../helpers'
import type { AnthropicEndpointCalls, TempCredentialStore } from '../helpers'
import { expectDoneAccount, expectEvent, expectProgress, startLoginStream } from '../sse'
import type { SseEvent } from '../sse'
let temp = undefined as TempCredentialStore | undefined

afterEach(async () => {
  vi.unstubAllGlobals()
  await temp?.cleanup()
  temp = undefined
})

async function tempStore(): Promise<string> {
  temp = await createTempCredentialStore()
  return temp.path
}

async function getLoopback(url: URL): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>()
  const req = request(url, (res) => {
    res.resume()
    res.on('end', resolve)
  })
  req.on('error', reject)
  req.end()
  await promise
}

async function completeLoopbackRedirect(
  events: AsyncGenerator<SseEvent>,
  code: string,
): Promise<void> {
  const authUrl = await expectEvent(events, 'auth_url')
  const { url } = JSON.parse(authUrl.data) as { url: string }
  const authorize = new URL(url)
  const redirect = new URL(authorize.searchParams.get('redirect_uri') ?? 'http://invalid')
  redirect.searchParams.set('code', code)
  redirect.searchParams.set('state', authorize.searchParams.get('state') ?? '')
  await getLoopback(redirect)
}

const LOGGED_IN_ACCOUNT = {
  provider: 'anthropic',
  type: 'oauth',
  key: 'email:ada@example.com|org:org-uuid-1',
  email: 'ada@example.com',
  orgName: 'Example Org',
}

const DEFAULT_SELECTION = {
  provider: 'anthropic',
  account: LOGGED_IN_ACCOUNT.key,
  model: 'claude-fable-5',
}

async function appWithMockedLogin(
  access = 'live-access',
  refresh = 'live-refresh',
): Promise<{ app: AgentApp; calls: AnthropicEndpointCalls }> {
  await tempStore()
  const calls = mockAnthropicEndpoints({
    token: () => tokenResponse(access, refresh),
    bootstrap: () => bootstrapResponse(),
  })
  return { app: createAgentServer(), calls }
}

interface LoginStream {
  response: Response
  events: AsyncGenerator<SseEvent>
}

async function loginToDone(app: AgentApp): Promise<{
  stream: LoginStream
  account: Record<string, unknown>
}> {
  const stream = await startLoginStream(app)
  await completePasteLogin(app, stream.events, 'pasted-authorization-code')
  await expectProgress(stream.events, 'Exchanging')
  const account = await expectDoneAccount(stream.events, LOGGED_IN_ACCOUNT)
  return { stream, account }
}

function mockUnsettledTokenExchange(): void {
  const { promise: unsettled } = Promise.withResolvers<Response>()
  mockAnthropicEndpoints({ token: () => unsettled })
}

async function appWithUnsettledLogin(): Promise<{ app: AgentApp; stream: LoginStream }> {
  await tempStore()
  mockUnsettledTokenExchange()
  const app = createAgentServer()
  const stream = await startLoginStream(app)
  return { app, stream }
}

export {
  appWithMockedLogin,
  appWithUnsettledLogin,
  completeLoopbackRedirect,
  DEFAULT_SELECTION,
  loginToDone,
  LOGGED_IN_ACCOUNT,
  mockUnsettledTokenExchange,
  tempStore,
}
