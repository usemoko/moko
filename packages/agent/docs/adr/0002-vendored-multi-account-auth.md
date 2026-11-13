# Vendored multi-account provider auth

The harness's auth moves from a single Claude credential mirrored through the OS keychain to a multi-account model: `@moko/agent-auth`, a package vendored-and-skimmed from oh-my-pi (MIT), owns a SQLite **credential store** holding one row per **provider account**; the sidecar swaps the active account's credential into pi-ai's single slot per turn; the keychain Claude flow is deleted outright.

## Reason

pi-ai's `CredentialStore` is one-credential-per-provider by design (`InMemoryCredentialStore` is the only shipped implementation), so multi-account auth cannot be configured on top of it — the store has to be owned by us. oh-my-pi's auth code (`github.com/can1357/oh-my-pi`, MIT) already implements the three pieces we need — a hardened SQLite credential store with identity-keyed rows, provider identity-capture hooks, and a single-process OAuth refresh engine — but it ships inside a ~10k-line fleet machinery (usage ledgers, refresh leases, broker mirrors, rotation/ranking pools) we do not want.

## Considered Options

- **npm dependency on `@oh-my-pi/*`**: rejected. The auth code is not packaged separately from the fleet machinery; pulling the package would drag in the quota/ranking/broker stack and a Bun-first toolchain. Vendoring a skimmed subset keeps the fork boundary explicit (and the MIT attribution unambiguous) at the cost of drift from upstream.
- **Hand-rolling a credential store**: rejected. Identity-keyed upsert semantics, soft-delete tombstones, and refresh-token rotation merging are subtle (upstream's comments document several production pitfalls); re-deriving them buys nothing.
- **Vendored-and-skimmed fork (chosen)**: `packages/agent-auth` carries the store contract + SQLite store, identity resolution plus the Anthropic bootstrap hook, and the trimmed refresh engine, with `LICENSE.oh-my-pi` and per-file provenance headers. pi-ai stays the dependency for OAuth flows, provider factories, streaming, and the model catalog.

## Skimmed vs deferred

Skimmed: `CredentialRowStore` contract; the SQLite store (schema, version-gated migration ladder, `(provider, identity_key)` rows, settings row for the active model selection, upsert/replace, soft delete, skip-write optimization); `email|org` identity resolution and `matchesReplacementCredential` (including the one-way org-scoped upgrade); the Anthropic after-exchange bootstrap hook; the Kimi fingerprint headers (persisted device UUID + KimiCLI-compatible `X-Msh-*` set, ticket #28); the Kimi account-id claim decode (`user_id|sub` from the access-token JWT, ticket #28); the generic refresh engine (60s skew, single-flight per row, merge-don't-replace, definitive-failure soft-delete).

Deferred (deliberately not vendored): the KDL flow engine and `rules/auth/*.kdl` (pi-ai's hand-written flows cover the same wire protocols), blocks/leases/usage/telemetry tables, pool/rank/rotation/select/cascade/policy modules, the auth broker/gateway, and the Codex identity hook (ticket #27). Upstream's 0→8 migration ladder is not inherited — the package restarts its own ladder at version 1.

## Consequences

- **Driver port**: upstream uses `bun:sqlite`; the port runs on Node's built-in `node:sqlite` (`DatabaseSync`, `exec` for DDL, explicit BEGIN/COMMIT transactions) so Bun stays out of the toolkit. `busy_timeout` is installed before the WAL pragma (upstream issue #2421).
- **Plaintext now, keychain later**: credentials rest in a plaintext SQLite file with owner-only (0600) permissions at a platform app-data path (`MOKO_CREDENTIAL_STORE_PATH` overrides it for tests/local mode). Moving behind the OS keychain later must be possible behind the store interface without callers changing. Upstream's corruption-recovery behavior (backup-and-rename on `SQLITE_CORRUPT`) was consciously dropped for v1.
- **Kimi fingerprint via a fetch wrapper**: pi-ai's Kimi flow sends no fingerprint headers and exposes no header seam (its provider-level `headers` field is not merged onto requests in pi-ai 1.5.2), so the vendored `X-Msh-*` headers — device UUID persisted next to the credential store — are injected by a global fetch wrapper installed at session creation, touching only `auth.kimi.com`/`api.kimi.com` requests. Kimi account identity is decoded from the access-token JWT (`user_id`/`sub`, per upstream's KDL claim config); opaque tokens stay identity-less, and a fresh device login supersedes the provider's identity-less rows rather than duplicating them.
- **Hard to reverse**: the skimmed fork drifts from upstream; future auth fixes must be cherry-picked by hand. The attribution and skim scope are recorded here and in the package header.
- **Custody cutover**: the `claude-oauth` keychain entry, the sidecar's `POST /auth/session` injection endpoint, the `GET /auth/rotations` SSE mirror, and the gui's Claude keychain module are deleted with no migration path (pre-release). The three Rust keychain commands remain for the moko auth token.
