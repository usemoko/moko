# Desktop sidecar distribution and trust constraints

**Date:** 2026-11-15
**Question:** What do primary Tauri, Node, pi, and platform sources establish about shipping and managing Moko's existing Node agent sidecar — bundling/runtime approaches and constraints across Linux, macOS, and Windows (startup/readiness, port/address discovery, shutdown/restart, local caller isolation/authentication, app-data and OS credential storage, signing/distribution, build/testing), and where do these conflict with existing scaffolding decisions?
**Ticket:** [#40](https://github.com/usemoko/moko/issues/40) under map [#38](https://github.com/usemoko/moko/issues/38)

All claims are cited to primary sources (official docs, source files, RFCs). Items I could not verify from a primary source are explicitly marked. No secrets or env values were inspected; only schema key names.

---

## TL;DR

- **Tauri v2 has first-class sidecar support**: `bundle.externalBin` with `-<target-triple>`-suffixed binaries, spawned via the shell plugin from Rust or JS, killed via `child.kill()`, with stdout/stderr/exit events. No port/address is injected by Tauri — discovery must be built (args/env + a port file or health poll).
- **A self-contained Node sidecar is feasible three ways**: (a) Node's own **single executable application (SEA)** — first-party but _Stability 1.1 (Active development)_, macOS **x64 not CI-tested**, Alpine excluded; (b) third-party bundlers such as `@yao-pkg/pkg` (the tool Tauri's own guide uses) — convenience vs. pinned/older Node bases; (c) ship a full `node` binary + JS payload as Tauri resources — simplest, largest, ships readable JS. pi requires Node ≥ 22.19 and this repo pins ≥ 26.13, so the runtime version is a real constraint for options (b).
- **`node:sqlite` (the credential store's driver) is at Release Candidate stability since Node 25.7** and unflagged since 22.13/23.4 — no native addon needed, which is what makes SEA/pkg viable at all.
- **The unauthenticated loopback channel (ADR 0001) is the main trust gap.** RFC 8252 documents loopback norms (bind the IP literal not `localhost`; `SO_EXCLUSIVEADDRUSE` on Windows; no `SO_REUSE*` on Linux) and confirms anything local can reach the port. A per-install random port + unguessable bearer token (delivered via argv/env from the shell, or a 0600 file) is the standard mitigation available without OS support; OS-level caller authentication does not exist on any desktop platform.
- **OS credential storage**: the shell already uses the `keyring` crate (v4; default stores: macOS Keychain, Windows Credential Manager, Linux Secret Service via zbus). Linux Secret Service has hard constraints (headless setups need manual daemon+unlock, WSL has no default collection, KDE Wallet is UTF-8-text-only) and the _credential store lives in the Node sidecar_, so moving to OS-keychain custody requires a secret bridge from Rust — keytar (the usual Node answer) is archived.
- **Signing**: macOS signs the whole `.app` (nested sidecar included) and requires Developer ID + notarization for direct download. Windows SmartScreen: the Tauri NSIS/MSI bundler signs the _installer, its plugin DLLs, and signable resources_ — from `tauri-bundler` source, **`externalBin` sidecars are packaged without an individual signing step**, so a Node sidecar would ship unsigned inside a signed installer unless pre-signed in CI; Windows 11 Smart App Control blocks unknown unsigned apps entirely.
- **No conflict with ADR 0001/0002 is forced yet**: both ADRs deliberately deferred packaging, auth, and keychain custody and demand they be revisited as decisions, not silently overridden.

---

## 1. Tauri sidecar mechanism (proven)

Source: [Embedding External Binaries](https://v2.tauri.app/develop/sidecar/) (Tauri v2 docs, updated 2026-06-15):

- `bundle.externalBin` entries are paths relative to `tauri.conf.json`; the CLI requires one executable **per target triple** named `<name>-<target-triple>` (e.g. `my-sidecar-x86_64-unknown-linux-gnu`, `my-sidecar-aarch64-apple-darwin`); host triple via `rustc --print host-tuple` (Rust ≥ 1.84). Windows binaries carry `.exe` before the suffix.
- Sidecars are run through the shell plugin: Rust `app.shell().sidecar("name")` (name only, not the path) or JS `Command.sidecar('binaries/name')`; both require explicit capability grants (`shell:allow-spawn`/`shell:allow-execute` with `sidecar: true`) in `capabilities/default.json`.
- Spawning returns `(rx, child)`: the channel yields `CommandEvent::Stdout/Stderr/Terminated` etc.; `child.kill()` terminates the process; `child.write()` sends stdin. ([sidecar docs](https://v2.tauri.app/develop/sidecar/), [shell plugin](https://v2.tauri.app/plugin/shell/))
- **Environment injection is limited to metadata**: `TAURI_ENV_PLATFORM`, `TAURI_ENV_ARCH`, `TAURI_ENV_FAMILY`, `TAURI_ENV_PLATFORM_VERSION`, `TAURI_ENV_TARGET_TRIPLE`, and `TAURI_ENV_DEBUG` are set for spawned commands — verified in [`crates/tauri-utils/src/config.rs`](https://raw.githubusercontent.com/tauri-apps/tauri/dev/crates/tauri-utils/src/config.rs) (ShellAllowlistScope docs). **No port/address variable is injected**; arguments/env must be passed explicitly by the app.
- Tauri does **not** auto-start sidecars in `tauri dev`; the dev flow keeps whatever `beforeDevCommand` starts. The current repo starts the sidecar manually (`pnpm --filter @moko/agent dev` → `local.ts`), and the shell crate does not yet depend on `tauri-plugin-shell` (`crates/shell/Cargo.toml` — confirmed locally).

## 2. Packaging the Node runtime (proven + options)

Sources: [Node SEA docs, v26.13.1](https://nodejs.org/api/single-executable-applications.html), [Tauri "Node.js as a sidecar" guide](https://v2.tauri.app/learn/sidecar-nodejs/) (updated 2026-09-21), [Node SQLite docs](https://nodejs.org/api/sqlite.html).

### Proven

- **SEA** (`node --build-sea`): injects a prepared blob into a copy of the `node` binary. Stability **1.1 — Active development**. Requires the _same_ Node version for blob generation and host binary. Optional VFS for assets added **v26.9.0**, Stability **1.0 — Early development**; VFS is read-only and **incompatible with `useSnapshot`/`useCodeCache`**; native addons can't load from the VFS (must be extracted to a real file first).
- SEA platform support is CI-tested only on **Windows, macOS arm64 (x64 explicitly _not_ supported/tested), and Linux distros supported by Node except Alpine** (all archs except s390x) — per the docs' "Platform support" section. Consequence: an x64-mac build of a SEA sidecar is uncharted; arm64-mac, Windows, and mainstream Linux are covered.
- macOS/Windows SEAs must be (re)signed after injection (`codesign --sign -`, `signtool`) — the docs' own walkthrough says so.
- `node:sqlite`: added v22.5.0; unflagged in v22.13.0/v23.4.0; **"SQLite is now a release candidate" in v25.7.0** (Stability 1.2). `DatabaseSync` is renamed to `Database` (old alias deprecated, DEP0210) — a future-facing note for `@moko/agent-auth` since it uses `DatabaseSync`. No native dependency, no flag needed on Node ≥ 23.4 / 26.x.
- pi requires Node ≥ 22.19 (`engines` in pi-ai/pi-agent-core package.json; repo root pins `node >= 26.13.0` in `package.json`). **Option (b) below must provide a Node ≥ 26.13-compatible base or the pin must be relaxed for the bundled artifact.**
- Tauri's own Node-sidecar guide uses **`@yao-pkg/pkg`** (the community fork of the archived `vercel/pkg`) to compile a self-contained binary, and explicitly notes the alternative of "embed the Node runtime itself … and ship bundled JavaScript as a resource" at the cost of size and readable-ish JS.

### Options (viability, not a recommendation)

| Option                                                                                | Pros                                                                                    | Constraints                                                                                                                                                                             |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (a) Node SEA of the compiled `dist` (single bundled CJS/ESM entry, or v26.9+ VFS/zip) | First-party toolchain, exact Node 26.13 match, no extra deps, easy per-triple CI matrix | Stability 1.1 (and VFS 1.0) — churn risk; no code cache/snapshot with VFS; macOS x64 untested → mac support realistically arm64-only unless Rosetta is accepted (question Q4)           |
| (b) `@yao-pkg/pkg` binary                                                             | What Tauri's guide demos; battle-tested in Tauri apps                                   | Third-party fork; pkg lineage pins Node bases per release — Node 26.13 availability unverified (marked; check `@yao-pkg/pkg` release notes before choosing)                             |
| (c) Ship `node` executable + `dist/` JS as Tauri `resources`                          | Zero bundler risk, trivially matches Node 26.13, debuggable                             | Largest download; JS readable in the install dir; two artifacts to spawn (`node server.js`) — still a single sidecar binary from Tauri's perspective if wrapped, or a two-process spawn |
| (d) Require system Node                                                               | Nothing to ship                                                                         | Violates "installable app" scope; OS package managers' Node is often < 22.19. Effectively ruled out by the map's destination                                                            |

`@hono/node-server`, `node:http`, `node:sqlite` are all built-ins — **no native addons in `@moko/agent`/`@moko/agent-auth` today**, so the "native addon limitations" corners of SEA/pkg don't bite unless a dependency changes.

## 3. Lifecycle, readiness, discovery, shutdown, recovery

Proven from the shell plugin API and Tauri docs:

- **Spawn/own**: only the shell (Rust) should spawn the sidecar so lifecycle is tied to the app process; the single-instance plugin (already registered first in `crates/shell/src/lib.rs`) guarantees one app instance on Windows/Linux, so a second-instance arg-forward can't double-spawn the sidecar.
- **Readiness**: no Tauri mechanism announces sidecar readiness; the established pattern is the app polling the sidecar's existing `GET /health` (or reading a readiness line from stdout events) before the gui's first request. The contract package already defines health.
- **Discovery**: Tauri injects no port. Current code hardcodes `http://127.0.0.1:8788` on both sides (gui `VITE_AGENT_URL` fallback; sidecar `AGENT_PORT`). Feasible replacements: pass `--port <ephemeral>` chosen by the shell (Rust binds port 0, or picks a free port and hands it over argv/env), or the sidecar writes a port file under the platform app-data dir (`app.path().app_data_dir()` per [app path docs](https://v2.tauri.app/reference/js/core/path/)) which the gui reads via a Tauri command. Ephemeral port + poll health is the simplest and removes fixed-port collisions (two dev instances, another moko copy).
- **Shutdown/restart**: `CommandEvent::Terminated { code, signal }` on the event channel + `child.kill()`; the shell should kill the child on `RunEvent::Exit` and can restart on unexpected termination with backoff. Whether Tauri v2 guarantees child reaping on app kill (esp. Windows job objects) was **not verified from source** — flagged Q5; the `tauri-plugin-process` exists for app-exit handling.
- **Recovery**: crash-loop policy (max restarts → user-facing error state) is a product decision, not a platform constraint.

## 4. Loopback trust and caller isolation

Proven:

- ADR 0001 states the channel is `127.0.0.1` with **no authentication in v1** and "anything on the machine can reach it". Current code confirms it: fixed port, no token check.
- RFC 8252 ([§7.3](https://www.rfc-editor.org/rfc/rfc8252.txt#section-7.3), [§8.3](https://www.rfc-editor.org/rfc/rfc8252.txt#section-8.3), App. B): loopback redirect URIs must allow any port; prefer the IP literal over `localhost` (avoids binding non-loopback interfaces via name resolution); Windows apps **SHOULD set `SO_EXCLUSIVEADDRUSE`** (prevents another process squatting the port); Linux apps **SHOULD NOT set `SO_REUSEPORT`/`SO_REUSEADDR`**; loopback listening is allowed by default firewall rules on Windows and macOS (App. B.3/B.4). These norms transfer directly to the sidecar's own OAuth callback servers too (pi's Claude flow already uses a loopback callback on a fixed port, 53692, per the existing research artifact `docs/research/2026-11-12-pi-vs-opencode-sdk.md`).
- **No desktop OS authenticates local HTTP callers.** macOS/Windows/Linux all let any same-user process connect to 127.0.0.1. The only OS-level discriminator is code signature (macOS can require clients to be signed; nothing similar exists for Windows/Linux localhost).

Viable hardening options (ranked by standardness):

1. **Random ephemeral port + per-launch unguessable bearer token.** The shell generates the token, passes it to the sidecar via argv/env, and hands it to the gui via an injected Tauri command (never via the URL). Mitigates opportunistic local processes and port squatting; standard practice (cf. how language servers and debug adapters authenticate loopback). Residual risk: same-user malware can read the gui's memory — accepted boundary for a single-user desktop app; this matches "isolate casual/accidental callers, not a rooted attacker".
2. Keep the fixed port but add the token (weaker: fixed port is squat-able between launches; `SO_EXCLUSIVEADDRUSE` on Windows helps).
3. IPC instead of HTTP (Unix domain socket / Windows named pipe + ACL): strongest local isolation, but abandons the hono HTTP server, the typed `hc` client, and ADR 0001's "thin client over HTTP" shape — large contract churn. Only worth it if the trust model ever includes hostile same-user software.

CSP note: `tauri.conf.json` currently sets `"csp": null`, i.e. **no Content Security Policy** ([Tauri CSP docs](https://v2.tauri.app/security/csp/): "The CSP protection is only enabled if set on the Tauri configuration file"). That's independent of the sidecar but is the other half of webview trust; the sidecar fetch itself (`http://127.0.0.1`) is allowed regardless because the custom protocol runs in a secure context where loopback is potentially trustworthy (common knowledge — **not** re-verified against the spec here, Q6).

## 5. OS credential storage

Proven:

- The shell already vendors the [`keyring` crate v4](https://github.com/open-source-cooperative/keyring-rs) (`crates/shell/Cargo.toml`), default feature `v1` = `apple-native-keyring-store/keychain` + `windows-native-keyring-store` + `zbus-secret-service-keyring-store` (from its [Cargo.toml](https://raw.githubusercontent.com/open-source-cooperative/keyring-rs/master/Cargo.toml)). The three existing `keychain_*` commands use it for the moko auth token.
- Linux backend constraints, from the [zbus-secret-service-keyring-store docs](https://docs.rs/zbus-secret-service-keyring-store/latest/zbus_secret_service_keyring_store/): requires a running Secret Service (gnome-keyring or KWallet) over the session D-Bus; **headless** environments need manual `dbus-launch` + `gnome-keyring-daemon --unlock` (CI workflow demonstrates); **WSL has no default collection** (every entry needs a `target` modifier); **KDE Wallet only stores UTF-8** (binary secrets need base64). The [Secret Service spec](https://specifications.freedesktop.org/secret-service/latest/) implementation behind it is the freedesktop standard.
- The **credential store (provider OAuth tokens) lives in the Node sidecar** as plaintext SQLite, 0600 (ADR 0002), with an explicit "keychain later, behind the store interface" consequence. To realize "later", the secret must cross from Rust (which owns OS keychain access) into Node. Options:
  - **Tauri command bridge**: shell exposes `credential_wrap/unwrap` (encrypt SQLite with a key held in the OS keychain). Reuses the existing keyring dependency and the existing specta command pattern; the sidecar calls these over the existing IPC — but that inverts custody (the key, not the credentials, sits in the keychain; the plaintext is only ever in the sidecar process, which already holds provider tokens in memory).
  - Native Node keychain addon: `keytar` is **archived** ([repo metadata](https://github.com/atom/node-keytar), verified via GitHub API), and N-API addons would need to be extracted from any SEA VFS — extra pain for option 2(a).
  - Keep plaintext 0600 (status quo): on macOS/Windows the file sits in the user-profile app-data dir; OS full-disk encryption is the real backstop. This is what many shipping apps do; the delta vs keychain is malware-resistance, not casual-access resistance.
- App-data locations: Tauri's `app.path().app_data_dir()` gives the per-platform dir (Keychain-backed or not); ADR 0002 already uses a platform app-data path with `MOKO_CREDENTIAL_STORE_PATH` override.

## 6. Signing and distribution

Proven:

- **macOS** ([Tauri macOS signing docs](https://v2.tauri.app/distribute/sign/macos/)): direct download requires a **Developer ID Application certificate + notarization** (App Store Connect API key or Apple ID + app-specific password env vars); free accounts can sign but _cannot notarize_; ad-hoc signing (`-`) works but forces users through Privacy & Security whitelisting. `codesign` on the `.app` signs nested executables with the bundle (standard codesign behavior; the Tauri bundler drives `codesign` over the bundle — **not re-verified line-by-line in bundler source**, Q7), so a SEA/pkg sidecar inside the bundle rides along — but any post-bundle injection would break the seal, so the sidecar must be fully built before `tauri build`.
- **Windows** ([Tauri Windows signing docs](https://v2.tauri.app/distribute/sign/windows/) + bundler source): SmartScreen warning for unsigned downloads; **Windows 11 Smart App Control blocks unknown unsigned apps entirely** (users can only disable SAC globally). EV no longer gets instant reputation (since 2024). Signing config: `bundle.windows.certificateThumbprint`/`digestAlgorithm`/`timestampUrl`, or `signCommand` (signtool, Azure Key Vault via relic, Azure Artifact Signing). **From source** ([`crates/tauri-bundler/src/bundle/windows/nsis/mod.rs`](https://github.com/tauri-apps/tauri/blob/dev/crates/tauri-bundler/src/bundle/windows/nsis/mod.rs), [msi/mod.rs](https://github.com/tauri-apps/tauri/blob/dev/crates/tauri-bundler/src/bundle/windows/msi/mod.rs)): when signing is configured the bundler signs the NSIS plugin DLLs / WiX extension DLLs, signable _resources_, the loader, and finally the **installer** — `generate_binaries_data` packages `externalBin` binaries **without an individual signing step**. Consequence: a Node sidecar bundled via `externalBin` on Windows ships **unsigned inside a signed installer** unless CI pre-signs each sidecar `.exe` with the same certificate before `tauri build`. Under SmartScreen the downloaded file is the installer (which is signed), but the unsigned sidecar is a reputation/AV/SAC liability (Q8 — exact SAC behavior for non-main exes unverified).
- **Linux** ([Tauri distribute overview](https://v2.tauri.app/distribute/)): deb/rpm/AppImage/snap/flatpak/AUR; no code signing for debs/AppImages; **flatpak/snap confinement changes everything** (D-Bus portal access for Secret Service, argv/env sandboxing of sidecars, static linking expectations). The deep-link plugin docs already note Snap/flatpak need extra D-Bus permissions.
- Bundle formats per platform include the `externalBin` automatically ([sidecar docs](https://v2.tauri.app/develop/sidecar/): "The Tauri CLI will handle the bundling of the sidecar binary as long as it exists").
- **Updater interplay** (not in scope here but adjacent): `tauri-plugin-updater` signs update artifacts with a separate updater keypair — flag for whichever ticket owns auto-updates.

## 7. Build and testing implications (proven or repo-local)

- Repo-local: `packages/agent` builds via project references (`tsc -b`), tests build agent-contract + agent-auth first (`pnpm test`). A packaged sidecar adds a step: `tsc -b` → bundle (SEA/pkg or copy node+dist) → rename to `-<triple>` suffix → `tauri build` per platform.
- CI matrix must build the sidecar on each target triple; **macOS needs arm64 (and optionally x64, which SEA doesn't cover — Q4)**. Cross-compiling SEAs is restricted (code cache/snapshots must be off; VFS zip is platform-neutral).
- `cargo tauri dev` flow: sidecar stays a manual dev process (or the shell can spawn `node dist/local.js` when `TAURI_ENV_DEBUG`/`cfg!(debug_assertions)` and fall back to the bundled sidecar in release — a common pattern, not yet decided).
- Testing: unit tests keep using `app.request` (hono in-memory) per ADR 0001; the spawn/kill/readiness path lives in Rust (shell crate) and is testable with `tauri::test` or a plain `Command` spawn in `#[test]` without a webview — unverified against the shell plugin's test helpers (Q9).
- Lint guardrail: any new `externalBin` rename script must pass `scripts/check-file-names.mjs` and oxlint.

## 8. Conflicts with existing decisions (and non-conflicts)

- **ADR 0001 (Node sidecar)** — _no contradiction, by design_: its Consequences explicitly scope out "Tauri-spawned sidecar lifecycle, bundling a Node runtime, and production packaging" and mark the channel "no authentication in v1 … not a security boundary". Everything in §2–§6 is the deferred work this ticket surveys. The composition-root/shared-contract architecture (single `createAgentServer(env)`, `@moko/agent-contract`) is compatible with every packaging option above.
- **ADR 0002 (vendored auth, plaintext SQLite)** — _no contradiction_: "keychain later must be possible behind the store interface" is exactly §5's bridge question; nothing here requires changing the store interface now.
- **Repo config friction to flag (not ADR conflicts)**: (1) fixed port `8788` + `VITE_AGENT_URL` hardcoding vs. ephemeral-port discovery; (2) `"csp": null` vs. the security posture a release will want; (3) repo Node pin `>= 26.13.0` vs. third-party bundler Node bases (§2).

## 9. Unresolved questions for the parent map

- **Q1 — Supported platforms**: macOS arm64 only, or x64 too (Rosetta for a SEA sidecar)? This gates the packaging option before any other choice.
- **Q2 — Packaging option**: SEA (first-party, stability 1.1) vs `@yao-pkg/pkg` (Tauri-guide blessed, needs Node 26.13 base verified) vs node+resources (simplest, fattest). Requires a spike-sized decision, not more research.
- **Q3 — Local trust model**: token-only (option 1) now and revisit IPC later, or design the contract so auth is a middleware that could accept both? Cheap to make it middleware-shaped now, expensive to retrofit.
- **Q4 — Credential custody**: accept plaintext-0600 for the first release (ADR 0002 status quo) or spec the Rust keychain bridge now? Linux Secret Service constraints (headless/WSL/KWallet-UTF-8) need a policy for "no Secret Service available" fallback regardless.
- **Q5 — Child reaping**: does the shell plugin kill sidecars reliably on Windows app exit (job objects), or must the shell track and kill explicitly? (Not verified from source.)
- **Q6 — Secure-context status**: confirm loopback fetch from the Tauri custom protocol is treated as trustworthy in the webview (practically observed in dev today, not spec-cited).
- **Q7 — macOS nested signing**: verify tauri-bundler signs externalBin inside the .app (codesign's recursive behavior suggests yes; not line-verified).
- **Q8 — Windows**: confirm SmartScreen/SAC treatment of an unsigned sidecar exe inside a signed installer; decide the CI pre-sign step.
- **Q9 — Test harness**: which harness tests spawn/kill/readiness (tauri::test vs plain Command tests).

## Source index

- Tauri: [sidecar](https://v2.tauri.app/develop/sidecar/) · [shell plugin](https://v2.tauri.app/plugin/shell/) · [Node.js as a sidecar](https://v2.tauri.app/learn/sidecar-nodejs/) · [CSP](https://v2.tauri.app/security/csp/) · [distribute](https://v2.tauri.app/distribute/) · [macOS signing](https://v2.tauri.app/distribute/sign/macos/) · [Windows signing](https://v2.tauri.app/distribute/sign/windows/) · source: [tauri-utils config.rs](https://raw.githubusercontent.com/tauri-apps/tauri/dev/crates/tauri-utils/src/config.rs), [tauri-bundler windows/nsis/mod.rs](https://github.com/tauri-apps/tauri/blob/dev/crates/tauri-bundler/src/bundle/windows/nsis/mod.rs), [msi/mod.rs](https://github.com/tauri-apps/tauri/blob/dev/crates/tauri-bundler/src/bundle/windows/msi/mod.rs)
- Node: [single executable applications](https://nodejs.org/api/single-executable-applications.html) · [node:sqlite](https://nodejs.org/api/sqlite.html)
- OAuth: [RFC 8252](https://www.rfc-editor.org/rfc/rfc8252.txt) (§6, §7.3, §8.1, §8.3–8.5, App. B)
- Keyring: [keyring-rs](https://github.com/open-source-cooperative/keyring-rs) (+ [Cargo.toml](https://raw.githubusercontent.com/open-source-cooperative/keyring-rs/master/Cargo.toml)) · [zbus-secret-service-keyring-store docs](https://docs.rs/zbus-secret-service-keyring-store/latest/zbus_secret_service_keyring_store/) · [secret-service-rs](https://github.com/open-source-cooperative/secret-service-rs) · [node-keytar (archived)](https://github.com/atom/node-keytar)
- Repo: `packages/agent/docs/adr/0001-node-sidecar.md` · `packages/agent/docs/adr/0002-vendored-multi-account-auth.md` · `crates/shell/{Cargo.toml,src/lib.rs,tauri.conf.json,capabilities/default.json}` · `packages/agent/src/local.ts` · `gui/src/lib/agent-auth-state.ts` · `docs/research/2026-11-12-pi-vs-opencode-sdk.md`
