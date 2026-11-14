import { describe, expect, it } from 'vite-plus/test'

import {
  appWithMockedCodex,
  CODEX_ACCOUNT,
  CODEX_DEFAULT_SELECTION,
  installCodexStoreCleanup,
} from './codex-harness'
import {
  chooseBrowserLogin,
  completeCodexLoopbackRedirect,
  expectBrowserAuthUrl,
  expectCodexDeviceCode,
  expectDeviceFlowRequests,
  finishBrowserLogin,
} from './codex-login-harness'
import { answerLoginSelect, expectAccounts } from './helpers'
import { codexAccessToken, codexTokenResponse, DEVICE_REDIRECT_URI } from './openai-codex-helpers'
import { expectDoneAccount, expectError, expectEvent, expectSseOk, startLoginStream } from './sse'

installCodexStoreCleanup()

/**
 * Login-flow seams for the OpenAI Codex provider (ticket #27): pi's real
 * Codex OAuth flows (browser + device code) drive a real loopback callback
 * server while auth.openai.com is mocked at globalThis.fetch. Identity
 * comes from the vendored JWT claim decode — the fixtures here are unsigned
 * JWTs in the exact shape auth.openai.com issues.
 */

describe('POST /auth/login (openai-codex browser)', () => {
  it('completes via the browser flow with the JWT-decoded account identity', async () => {
    const { app, calls } = await appWithMockedCodex({
      token: () => codexTokenResponse(codexAccessToken(), 'codex-refresh'),
    })
    const stream = await startLoginStream(app, 'openai-codex')
    await chooseBrowserLogin(app, stream.events)

    const url = await expectBrowserAuthUrl(stream.events)
    const account = await finishBrowserLogin(stream.events, url, 'codex-authorization-code')
    expectSseOk(stream.response)

    // The token exchange carried the loopback authorization code.
    expect(calls.tokens[0]).toMatchObject({
      grant_type: 'authorization_code',
      code: 'codex-authorization-code',
    })
    // The done account and the stored account expose only the public
    // provider/type/identity fields — no store row id, no tokens.
    expect(account).toEqual(CODEX_ACCOUNT)
    await expectAccounts(app, [account], CODEX_DEFAULT_SELECTION)
  })

  it('emits an error when the token exchange fails', async () => {
    const { app } = await appWithMockedCodex({
      token: () =>
        new Response('internal error', { status: 500, headers: { 'content-type': 'text/plain' } }),
    })
    const stream = await startLoginStream(app, 'openai-codex')
    await answerLoginSelect(app, stream.events, 'browser')

    const url = await expectBrowserAuthUrl(stream.events)
    await expectEvent(stream.events, 'paste')
    await completeCodexLoopbackRedirect(url, 'codex-authorization-code')
    // pi's Codex flow names the failing operation: "OpenAI Codex token
    // exchange failed (500): ..." (unlike Anthropic's "Token exchange
    // request failed").
    await expectError(stream.events, 'token exchange failed')
  })
})

describe('POST /auth/login (openai-codex device code)', () => {
  it('completes via the device-code flow, polling until authorization', async () => {
    const { app, calls } = await appWithMockedCodex({
      usercode: () =>
        Response.json({ device_auth_id: 'device-auth-1', user_code: 'WXYZ-1234', interval: 1 }),
      devicePoll: (_body, index) =>
        index === 0
          ? new Response(undefined, { status: 403 })
          : Response.json({ authorization_code: 'device-code-1', code_verifier: 'verifier-1' }),
      token: () => codexTokenResponse(codexAccessToken(), 'codex-refresh'),
    })
    const stream = await startLoginStream(app, 'openai-codex')
    await answerLoginSelect(app, stream.events, 'device_code')
    await expectCodexDeviceCode(stream.events)

    const account = await expectDoneAccount(stream.events, CODEX_ACCOUNT)
    expectDeviceFlowRequests(calls, {
      grant_type: 'authorization_code',
      code: 'device-code-1',
      code_verifier: 'verifier-1',
      redirect_uri: DEVICE_REDIRECT_URI,
    })
    expect(account).toEqual(CODEX_ACCOUNT)
    await expectAccounts(app, [account], CODEX_DEFAULT_SELECTION)
  })

  it('can be cancelled while the device flow is polling', async () => {
    const { app } = await appWithMockedCodex({
      usercode: () =>
        Response.json({ device_auth_id: 'device-auth-1', user_code: 'WXYZ-1234', interval: 1 }),
      devicePoll: () => new Response(undefined, { status: 403 }),
    })
    const stream = await startLoginStream(app, 'openai-codex')
    await answerLoginSelect(app, stream.events, 'device_code')
    await expectEvent(stream.events, 'device_code')

    const cancel = await app.request('http://127.0.0.1/auth/login/cancel', { method: 'POST' })
    expect(cancel.status).toBe(204)
    await expectError(stream.events, 'cancelled')
  })
})

describe('openai-codex multi-account (one workspace, distinct member emails)', () => {
  it('keeps both members signed in and replaces a same-member re-login in place', async () => {
    // The token endpoint answers each authorization code with that
    // member's access-token JWT: the same ChatGPT workspace, distinct
    // profile emails. The workspace id is the shared org scope, so the
    // per-user identity is the email — two members must coexist as
    // distinct accounts (spec #29).
    const members: Record<string, { account: Record<string, unknown>; email: string }> = {
      'code-ada': { account: CODEX_ACCOUNT, email: 'ada@example.com' },
      'code-grace': {
        account: {
          provider: 'openai-codex',
          type: 'oauth',
          key: 'email:grace@example.com|org:chatgpt-acc-1',
          email: 'grace@example.com',
          orgName: 'plus',
        },
        email: 'grace@example.com',
      },
    }
    const { app } = await appWithMockedCodex({
      token: (body) => {
        const member = members[String(body.code ?? '')]
        if (!member) {
          throw new Error(`unexpected authorization code: ${String(body.code ?? '')}`)
        }
        return codexTokenResponse(
          codexAccessToken({ accountId: 'chatgpt-acc-1', email: member.email }),
          `${member.email}-refresh`,
        )
      },
    })

    // Browser logins race a loopback callback server on a fixed port, so
    // the three logins below run sequentially in this one suite (never in
    // parallel files).
    const browserLoginAs = async (code: string): Promise<Record<string, unknown>> => {
      const member = members[code]
      if (!member) {
        throw new Error(`unknown login code: ${code}`)
      }
      const stream = await startLoginStream(app, 'openai-codex')
      await chooseBrowserLogin(app, stream.events)
      const url = await expectBrowserAuthUrl(stream.events)
      await expectEvent(stream.events, 'paste')
      await completeCodexLoopbackRedirect(url, code)
      return expectDoneAccount(stream.events, member.account)
    }

    const ada = await browserLoginAs('code-ada')
    expect(ada).toEqual(CODEX_ACCOUNT)
    await expectAccounts(app, [ada], CODEX_DEFAULT_SELECTION)

    // Same ChatGPT workspace, different member email: a second account,
    // not an overwrite.
    const grace = await browserLoginAs('code-grace')
    expect(grace).toEqual(members['code-grace']?.account)
    await expectAccounts(app, [ada, grace])

    // Re-authenticating the same member replaces its account in place:
    // still two accounts, same public keys.
    const adaAgain = await browserLoginAs('code-ada')
    expect(adaAgain).toEqual(CODEX_ACCOUNT)
    await expectAccounts(app, [ada, grace])
  })
})
