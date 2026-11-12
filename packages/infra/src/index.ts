/* oxlint-disable node/no-sync -- Pulumi programs run a single synchronous planning pass */
/* oxlint-disable import/no-nodejs-modules -- the Pulumi program runs on Node */
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

/* oxlint-disable import/no-namespace -- Pulumi programs conventionally use namespace imports */
import * as cloudflare from '@pulumi/cloudflare'
import * as pulumi from '@pulumi/pulumi'

// Stack config. `accountId`, `betterAuthUrl`, `corsOrigin`, `githubClientId`,
// and `mokoDeepLinkScheme` are plain values; `betterAuthSecret` and
// `githubClientSecret` are Pulumi config secrets (set with
// `pulumi config set <name> <value> --secret`) and are delivered to the
// Worker as `secret_text` bindings, so they never appear in plaintext code
// or state.
const config = new pulumi.Config()
const accountId = config.require('accountId')
const betterAuthSecret = config.requireSecret('betterAuthSecret')
const betterAuthUrl = config.require('betterAuthUrl')
const corsOrigin = config.require('corsOrigin')
const githubClientId = config.require('githubClientId')
const githubClientSecret = config.requireSecret('githubClientSecret')
const mokoDeepLinkScheme = config.require('mokoDeepLinkScheme')

const db = new cloudflare.D1Database('database', {
  accountId,
  name: 'moko-database',
})

// The server bundle is produced by the tsdown build in services/server
// (`pnpm --filter server build`). It must exist before preview/up because
// the provider reads the files during diffing. The entry is uploaded as the
// main module; the remaining chunks in dist are uploaded as extra module
// files.
const distDir = path.resolve(import.meta.dirname, '../../../services/server/dist')
const entryFile = 'index.mjs'

function readDist() {
  const entryPath = path.join(distDir, entryFile)
  const chunks = readdirSync(distDir)
    .filter((file) => file.endsWith('.mjs') && file !== entryFile && file !== 'local.mjs')
    .map((file) => path.join(distDir, file))
  return { entryPath, chunks }
}

const { entryPath, chunks } = readDist()
const entrySha256 = createHash('sha256').update(readFileSync(entryPath)).digest('hex')

// oxlint-disable-next-line eslint/no-new -- Pulumi resources register themselves
new cloudflare.WorkersScript('server', {
  accountId,
  scriptName: 'moko-server',
  contentFile: entryPath,
  contentSha256: entrySha256,
  mainModule: entryFile,
  compatibilityDate: '2026-11-01',
  compatibilityFlags: ['nodejs_compat'],
  files: Object.fromEntries(
    chunks.map((filePath) => [
      path.basename(filePath),
      { contentFile: filePath, contentType: 'application/javascript+module' },
    ]),
  ),
  bindings: [
    { name: 'DB', type: 'd1', databaseId: db.uuid },
    { name: 'CORS_ORIGIN', type: 'plain_text', text: corsOrigin },
    { name: 'BETTER_AUTH_URL', type: 'plain_text', text: betterAuthUrl },
    { name: 'BETTER_AUTH_SECRET', type: 'secret_text', text: betterAuthSecret },
    { name: 'GITHUB_CLIENT_ID', type: 'plain_text', text: githubClientId },
    { name: 'GITHUB_CLIENT_SECRET', type: 'secret_text', text: githubClientSecret },
    { name: 'MOKO_DEEP_LINK_SCHEME', type: 'plain_text', text: mokoDeepLinkScheme },
  ],
})

// oxlint-disable-next-line eslint/no-new -- Pulumi resources register themselves
new cloudflare.WorkersScriptSubdomain('server-subdomain', {
  accountId,
  scriptName: 'moko-server',
  enabled: true,
})

// Consumed by the deploy-time migration step (`pnpm db:migrate:deploy`):
// drizzle-kit's D1 HTTP driver needs the database UUID.
export const databaseUuid = db.uuid
