import { drizzleAdapter } from '@better-auth/drizzle-adapter/relations-v2'
import type { Database } from '@moko/db'
import { account, session, user, verification } from '@moko/db/schema/auth'
import { betterAuth } from 'better-auth'

interface AuthConfig {
  BETTER_AUTH_URL: string
  BETTER_AUTH_SECRET: string
  CORS_ORIGIN: string
}

function createAuth(env: AuthConfig, database: Database, desktopOrigins: readonly string[] = []) {
  return betterAuth({
    database: drizzleAdapter(database, {
      provider: 'sqlite',
      schema: { account, session, user, verification },
    }),
    trustedOrigins: [env.CORS_ORIGIN, ...desktopOrigins],
    emailAndPassword: { enabled: true },
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    advanced: {
      defaultCookieAttributes: {
        sameSite: 'none',
        secure: true,
        httpOnly: true,
      },
    },
    plugins: [],
  })
}

type Auth = ReturnType<typeof createAuth>

type Session = Auth['$Infer']['Session']

export { createAuth, type Auth, type AuthConfig, type Session }
