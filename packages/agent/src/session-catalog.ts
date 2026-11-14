import type { Credential } from '@earendil-works/pi-ai'

import { swapIntoSlot } from './session-turn.js'
import type { ProviderModels, SessionContext } from './session-types.js'

// One provider's catalog entry: its first configured account swapped into
// pi-ai's slot, then the chat models pi-ai reports as available. getAvailable
// runs its auth check against pi-ai's single slot, so the swap must happen
// first (an OAuth slot credential short-circuits the check — no network).
// The slot is keyed per provider, so each provider's swap + lookup only
// touches its own entry.
async function catalogEntry(
  ctx: SessionContext,
  provider: string,
): Promise<ProviderModels | undefined> {
  const [row] = ctx.credentialStore.listAuthCredentials(provider)
  if (!row) {
    return undefined
  }
  await swapIntoSlot(ctx, provider, row.credential as Credential)
  const models = await ctx.models.getAvailable(provider)
  return { provider, models: models.map((model) => ({ id: model.id, name: model.name })) }
}

// The picker catalog: per provider with configured auth, the chat models
// pi-ai reports as available. Providers are independent (per-provider slot
// keys), so the lookups run in parallel; Promise.all preserves provider
// order and the resulting slot state matches the sequential walk.
async function listAvailableModels(ctx: SessionContext): Promise<ProviderModels[]> {
  const providers = [
    ...new Set(ctx.credentialStore.listAuthCredentials().map((row) => row.provider)),
  ]
  const entries = await Promise.all(providers.map((provider) => catalogEntry(ctx, provider)))
  return entries.filter((entry): entry is ProviderModels => entry !== undefined)
}

export { listAvailableModels }
