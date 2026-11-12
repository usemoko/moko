/* oxlint-disable import/group-exports, typescript/no-empty-interface */
import type { ServerEnv } from './src/services'

// Types for the cloudflare:workers environment. The bindings must mirror the
// Pulumi program in packages/infra (see its WorkersScript bindings): DB (D1),
// CORS_ORIGIN, BETTER_AUTH_URL, GITHUB_CLIENT_ID, MOKO_DEEP_LINK_SCHEME
// (plain text), plus BETTER_AUTH_SECRET and GITHUB_CLIENT_SECRET (secret
// text).
export type CloudflareEnv = ServerEnv

declare global {
  namespace Cloudflare {
    // oxlint-disable-next-line typescript/no-empty-interface -- merges with the workers-types Env
    interface Env extends CloudflareEnv {}
  }
}
