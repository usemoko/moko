# Pulumi over Alchemy for Cloudflare infrastructure

Infrastructure is declared as a Pulumi TypeScript program (`packages/infra`) with a local file state backend and a single `prod` stack, replacing the Alchemy (beta) stack that previously defined the Worker and D1 database.

Alchemy bundled the worker and ran migrations itself; Pulumi does neither, so the deploy chain became an explicit manual command (build → `pulumi up` → drizzle-kit migrate over the D1 HTTP driver) and bundling moved to the existing tsdown setup. Pulumi is boring, stable, and its Cloudflare provider (v6, Terraform-aligned) exposes exactly the resources the spec needs (`D1Database`, `WorkersScript` with `contentFile` + `contentSha256`, `WorkersScriptSubdomain`); Alchemy is beta software with an unstable API. The trade-off accepted: no hosted state service — state lives in a local directory whose loss requires re-importing resources, and config secrets are protected by a passphrase whose loss is unrecoverable (both documented in `packages/infra/README.md`).

## Considered Options

- **Stay on Alchemy**: rejected. It is beta software with an unstable API, and the owner explicitly wants Pulumi; nothing had ever been deployed, so switching cost nothing.
- **Pulumi with a remote state backend (Pulumi Cloud or self-hosted)**: rejected for now. The team is one maintainer and deploys manually; a hosted state service adds a dependency and an account for no current benefit. Migrating to remote state later is a documented, supported move.
- **Local file state backend (chosen)**: boring and offline-friendly, at the cost of the passphrase/state-loss caveats above and state that lives on one machine.
