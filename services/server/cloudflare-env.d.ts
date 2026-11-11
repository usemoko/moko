/* oxlint-disable import/group-exports, typescript/no-empty-interface */
import type { ServerEnv } from './src/services'

// Types for the cloudflare:workers environment. The bindings must mirror the
// Pulumi program in packages/infra (see its WorkersScript bindings): DB (D1),
// CORS_ORIGIN, BETTER_AUTH_URL, plus the secret-text bindings for auth
// (BETTER_AUTH_SECRET, GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET).
export type CloudflareEnv = ServerEnv

declare global {
  namespace Cloudflare {
    // oxlint-disable-next-line typescript/no-empty-interface -- merges with the workers-types Env
    interface Env extends CloudflareEnv {}
  }
}
