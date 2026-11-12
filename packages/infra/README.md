# @moko/infra

Pulumi TypeScript program for moko's Cloudflare infrastructure: one D1 database
and one Workers script (`moko-server`) with the workers.dev subdomain enabled.
It replaces the former Alchemy stack (ADR 0001).

## Layout

- `Pulumi.yaml` — project `moko-infra`, Node.js runtime, program entry
  `dist/index.js` (the compiled output of `src/index.ts`; `typescript: false`
  because Pulumi's vendored ts-node cannot load the workspace's TypeScript 7,
  so the program is compiled ahead of time by the package's `build` script)
- `src/index.ts` — the Pulumi program (D1 database, Workers script, subdomain),
  type-checked with the repo's `check-types` gate and compiled to `dist/`
- `src/deploy.mjs` — the manual deploy chain (`pnpm deploy`)
- `Pulumi.prod.yaml` — generated locally per machine (`pulumi stack init` +
  `pulumi config set`); secret values are ciphertext, never committed
  (gitignored along with `state/`)
- `state/` — **not committed**; the local file state backend lives here
- `.env.schema` — the varlock schema for the Pulumi CLI's own needs (the
  passphrase); the Worker's env vars are Pulumi stack config, not varlock items

## State backend

The `prod` stack uses Pulumi's self-managed **local file backend**:

```bash
cd packages/infra
pulumi login file://./state
pulumi stack init prod
```

Stack state lands in `packages/infra/state/.pulumi/stacks/moko-infra/prod.json`.
**If the `state/` directory is lost, every resource must be recreated or
manually re-imported** — Pulumi no longer knows what exists in Cloudflare.
Consider backing the directory up after each deploy.

## Passphrase (secrets provider)

The local backend uses the per-stack `passphrase` secrets provider. The
passphrase is managed by varlock (`PULUMI_CONFIG_PASSPHRASE` in this package's
encrypted `.env`, auto-loaded on every script run) and must be present in the
shell for `stack init`, `preview`, `up`, and `config set --secret`.

**Losing the passphrase makes the config secrets in `Pulumi.prod.yaml`
unrecoverable** — the ciphertext (including `betterAuthSecret` and
`githubClientSecret`) becomes garbage with no recovery path. Store it somewhere
durable before setting real secrets.

## Cloudflare credentials

Only needed for real deploys, and only from the **deployer's shell** — never in
local mode, never in this repo's env files.

- `pulumi up` needs `CLOUDFLARE_API_TOKEN` (env var; kept out of state/config)
  with account-level permissions:
  - **Workers Scripts: Edit**
  - **D1: Edit** (add explicitly — the "Edit Cloudflare Workers" template lacks it)
- The migration step needs `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_D1_TOKEN`
  (may be the same token if it has **D1: Edit**; a migration-only token can be
  scoped to just that permission).

`pulumi preview` needs **no** Cloudflare token: the provider builds its client
without validating credentials and a create-only plan makes no API calls. Keep
it that way — do not add `cloudflare.get*` data sources or run preview with
`--refresh`.

## One-time account setup

The account must already own a **workers.dev subdomain** (Workers → Settings →
Subdomain in the Cloudflare dashboard). Claiming it is a one-time manual act;
`WorkersScriptSubdomain { enabled: true }` errors on first `up` until claimed.

## Stack config

```bash
pulumi config set accountId <cloudflare-account-id>
pulumi config set betterAuthUrl https://moko-server.<account-subdomain>.workers.dev
pulumi config set corsOrigin <origin>
pulumi config set githubClientId <github-oauth-app-client-id>
pulumi config set mokoDeepLinkScheme moko://auth/callback
pulumi config set betterAuthSecret <secret> --secret
pulumi config set githubClientSecret <secret> --secret
```

## Deploy

```bash
pnpm deploy        # from the repo root
```

chains, in order:

1. `pnpm --filter server build` — tsdown bundle → `services/server/dist` (entry
   module `index.mjs`, uploaded with its chunks as ES modules)
2. `pnpm run build` (infra) — compile the Pulumi program `src/index.ts` →
   `dist/index.js`
3. `pulumi up` — create/update the D1 database and Workers script (bundle
   uploaded as a content file with its SHA-256 for change detection)
4. `pnpm db:migrate:deploy` — drizzle-kit migrate over the D1 HTTP driver,
   using the database UUID from `pulumi stack output databaseUuid` and the
   Cloudflare credentials from the deployer's shell

Re-running the chain is safe: Pulumi diffs and drizzle tracks applied
migrations.

## Preview

```bash
cd packages/infra
pnpm preview
```

The `preview` script compiles the Pulumi program first. The server bundle must
also exist (`pnpm --filter server build`) because the provider reads
`contentFile` during diffing.
