# @moko/db

Database package: one drizzle-typed client over a driver seam.

## Driver seam

`createDb(driver)` accepts either a Cloudflare D1 binding (production) or a
local SQLite file path (development) and returns the same drizzle-typed client
(sqlite dialect throughout):

```ts
createDb({ d1: env.DB }) // Cloudflare Workers
createDb({ sqlite: './local.db' }) // local Node
```

## Local workflow (no Cloudflare credentials)

```sh
# generate migration files from the schema
pnpm --filter @moko/db db:generate

# apply migrations to a local SQLite file (default ./local.db,
# override with MOKO_LOCAL_DB_URL, e.g. file:/tmp/moko.db)
pnpm --filter @moko/db db:migrate:local

# verify: apply migrations from empty + write/read round-trip
pnpm --filter @moko/db test
```

## Deploy (production D1)

`pnpm --filter @moko/db db:migrate:deploy` uses drizzle-kit's D1 HTTP driver.
Cloudflare credentials (`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_DATABASE_ID`,
`CLOUDFLARE_D1_TOKEN`) come from the deployer's shell, never from local mode.
