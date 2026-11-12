#!/usr/bin/env node
/* oxlint-disable import/no-nodejs-modules, node/no-sync -- deploy script runs a sequential shell chain */
// Manual deploy chain: build the server bundle and the infra program ->
// pulumi up -> migrate the D1 database over drizzle-kit's D1 HTTP driver.
//
// Prerequisites (deployer's shell only, never local mode):
//   - PULUMI_CONFIG_PASSPHRASE (auto-loaded by varlock from packages/infra/.env)
//   - CLOUDFLARE_API_TOKEN for `pulumi up`
//   - CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_D1_TOKEN for the migration step
//     (CLOUDFLARE_D1_TOKEN may equal CLOUDFLARE_API_TOKEN if it has D1: Edit)
import { execSync } from 'node:child_process'
import { join } from 'node:path'

const infraDir = join(import.meta.dirname, '..')
const repoRoot = join(infraDir, '..', '..')

function run(command, cwd, env = {}) {
  console.log(`\n$ ${command}`)
  execSync(command, { cwd, env: { ...process.env, ...env }, stdio: 'inherit' })
}

run('pnpm --filter server build', repoRoot)
run('pnpm run build', infraDir)
run('pulumi up', infraDir, { PULUMI_CONFIG_PASSPHRASE: process.env.PULUMI_CONFIG_PASSPHRASE })

const databaseUuid = execSync('pulumi stack output databaseUuid', {
  cwd: infraDir,
  env: { ...process.env, PULUMI_CONFIG_PASSPHRASE: process.env.PULUMI_CONFIG_PASSPHRASE },
})
  .toString()
  .trim()

run('pnpm db:migrate:deploy', join(repoRoot, 'packages', 'db'), {
  CLOUDFLARE_DATABASE_ID: databaseUuid,
})

console.log('\nDeploy complete.')
