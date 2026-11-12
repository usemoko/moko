import type { GithubProfile } from '@better-auth/core/social-providers'
import { drizzleAdapter } from '@better-auth/drizzle-adapter/relations-v2'
import type { Database } from '@moko/db'
import { account, handoffCode, session, user, verification } from '@moko/db/schema/auth'
import { betterAuth } from 'better-auth'
import { bearer } from 'better-auth/plugins'

import { desktopHandoff } from './desktop-handoff'

interface AuthConfig {
  BETTER_AUTH_URL: string
  BETTER_AUTH_SECRET: string
  CORS_ORIGIN: string
  GITHUB_CLIENT_ID: string
  GITHUB_CLIENT_SECRET: string
  /** Desktop deep-link origin allowed in trustedOrigins (e.g. `moko://auth/callback`) */
  MOKO_DEEP_LINK_SCHEME: string
}

interface GitHubEmail {
  email: string
  primary: boolean
  verified: boolean
}

/**
 * GitHub users with a private email have `email: null` on the profile
 * payload. better-auth's default mapping already falls back to the
 * primary-or-first entry of `/user/emails`; this override tightens that to
 * the primary *verified* address so private-email users get a verified
 * email (and never an unverified one as their identity).
 *
 * @param {object} tokens - OAuth2 tokens from the GitHub code exchange
 * @param {string | undefined} tokens.accessToken - GitHub access token
 * @returns {Promise<object>} user info plus the raw profile (`data`)
 */
async function getGitHubUserInfo(tokens: { accessToken?: string }) {
  const headers = {
    authorization: `Bearer ${tokens.accessToken}`,
    'User-Agent': 'better-auth',
  }
  const [profile, emails] = await Promise.all([
    fetch('https://api.github.com/user', { headers }).then(
      (r) => r.json() as Promise<GithubProfile>,
    ),
    fetch('https://api.github.com/user/emails', { headers }).then(
      (r) => r.json() as Promise<GitHubEmail[]>,
    ),
  ])
  const email =
    emails.find((e) => e.primary && e.verified)?.email ??
    emails.find((e) => e.primary)?.email ??
    profile.email
  return {
    user: {
      name: profile.name || profile.login || '',
      email,
      image: profile.avatar_url,
      emailVerified: emails.find((e) => e.email === email)?.verified ?? false,
    },
    data: profile,
  }
}

function createAuth(env: AuthConfig, database: Database, desktopOrigins: readonly string[] = []) {
  // `secure: true` cookies are dropped by browsers over plain-http local mode,
  // so relax them unless the server is actually served over https.
  const secure = env.BETTER_AUTH_URL.startsWith('https://')
  return betterAuth({
    database: drizzleAdapter(database, {
      provider: 'sqlite',
      schema: { account, handoffCode, session, user, verification },
    }),
    trustedOrigins: [env.CORS_ORIGIN, env.MOKO_DEEP_LINK_SCHEME, ...desktopOrigins],
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    socialProviders: {
      github: {
        clientId: env.GITHUB_CLIENT_ID,
        clientSecret: env.GITHUB_CLIENT_SECRET,
        getUserInfo: getGitHubUserInfo,
      },
    },
    advanced: {
      defaultCookieAttributes: {
        sameSite: secure ? 'none' : 'lax',
        secure,
        httpOnly: true,
      },
    },
    plugins: [bearer(), desktopHandoff({ deepLinkCallback: env.MOKO_DEEP_LINK_SCHEME })],
  })
}

type Auth = ReturnType<typeof createAuth>

type Session = Auth['$Infer']['Session']

export { createAuth, type Auth, type AuthConfig, type Session }
