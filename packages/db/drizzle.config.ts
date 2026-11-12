import 'varlock/auto-load'
import { defineConfig } from 'drizzle-kit'

// Deploy-time config for the production D1 database.
// DOCS: https://orm.drizzle.team/docs/guides/d1-http-with-drizzle-kit
// Cloudflare credentials come from the deployer's shell environment,
// never from local-mode tooling:
//   CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_DATABASE_ID, CLOUDFLARE_D1_TOKEN
export default defineConfig({
  schema: './src/schema/index.ts',
  out: './src/migrations',
  dialect: 'sqlite',
  driver: 'd1-http',
  dbCredentials: {
    accountId: process.env.CLOUDFLARE_ACCOUNT_ID ?? '',
    databaseId: process.env.CLOUDFLARE_DATABASE_ID ?? '',
    token: process.env.CLOUDFLARE_D1_TOKEN ?? '',
  },
})
