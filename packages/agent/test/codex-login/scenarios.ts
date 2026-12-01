/**
 * Scenario-level drivers for the Codex multi-account login suite, on top of
 * codex-login-harness.ts's browser-flow drivers.
 */

import { expect } from 'vite-plus/test'

import type { AgentApp } from '../../src/index'
import { CODEX_ACCOUNT } from '../codex/harness'
import { expectAccounts } from '../helpers'
import { codexAccessToken, codexTokenResponse } from '../openai-codex/helpers'
import { expectDoneAccount, expectEvent, startLoginStream } from '../sse'
import { chooseBrowserLogin, completeCodexLoopbackRedirect, expectBrowserAuthUrl } from './harness'

// The shared ChatGPT workspace's members: the same org scope, distinct
// profile emails, so the per-user identity is the email and two members
// must coexist as distinct accounts (spec #29).
const CODEX_MEMBERS: Record<string, { account: Record<string, unknown>; email: string }> = {
  'code-ada': {
    account: { ...CODEX_ACCOUNT, groundingEligible: false },
    email: 'ada@example.com',
  },
  'code-grace': {
    account: {
      provider: 'openai-codex',
      type: 'oauth',
      key: 'email:grace@example.com|org:chatgpt-acc-1',
      email: 'grace@example.com',
      orgName: 'plus',
      groundingEligible: false,
    },
    email: 'grace@example.com',
  },
}

// Token mock answering each authorization code with that member's
// access-token JWT: the same workspace id, the member's email claim.
function codexMembersToken(body: Record<string, unknown>): Response {
  const member = CODEX_MEMBERS[String(body.code ?? '')]
  if (!member) {
    throw new Error(`unexpected authorization code: ${String(body.code ?? '')}`)
  }
  return codexTokenResponse(
    codexAccessToken({ accountId: 'chatgpt-acc-1', email: member.email }),
    `${member.email}-refresh`,
  )
}

// One full browser login for `code`, returning the terminal done account.
// Browser logins race a loopback callback server on a fixed port, so these
// run sequentially within one suite (never in parallel files).
async function loginCodexMember(app: AgentApp, code: string): Promise<Record<string, unknown>> {
  const member = CODEX_MEMBERS[code]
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

// Logs in `code` and asserts the resulting accounts listing + selection.
async function loginCodexMemberExpectingAccounts(
  app: AgentApp,
  code: string,
  expected: { accounts: Record<string, unknown>[]; selection?: Record<string, unknown> },
): Promise<Record<string, unknown>> {
  const account = await loginCodexMember(app, code)
  expect(account).toEqual(CODEX_MEMBERS[code]?.account)
  await expectAccounts(app, expected.accounts, expected.selection)
  return account
}

export { CODEX_MEMBERS, codexMembersToken, loginCodexMember, loginCodexMemberExpectingAccounts }
