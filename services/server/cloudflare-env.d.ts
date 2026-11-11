/* oxlint-disable import/group-exports, typescript/no-empty-interface */
import type { ServerEnv } from '@moko/infra/alchemy.run'

// This file infers types for the cloudflare:workers environment from your Alchemy Worker.
// @see https://alchemy.run/cloudflare/compute/workers

// Auth config is declared in the varlock env schema (services/server/.env.schema)
// and delivered as Workers secret bindings in production; intersect so the
// entry point satisfies ServerEnv without depending on infra internals.
export type CloudflareEnv = ServerEnv & {
  readonly GITHUB_CLIENT_ID: string
  readonly GITHUB_CLIENT_SECRET: string
  readonly MOKO_DEEP_LINK_SCHEME: string
}

declare global {
  type Env = CloudflareEnv
}

declare module 'cloudflare:workers' {
  namespace Cloudflare {
    export interface Env extends CloudflareEnv {}
  }
}
