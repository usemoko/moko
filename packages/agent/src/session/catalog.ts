import type { Api, Credential, Model } from '@earendil-works/pi-ai'
import { credentialAccountKey } from '@moko/agent-auth'
import type { StoredAuthCredential } from '@moko/agent-auth'
import type { ModelOption } from '@moko/agent-contract'
import { type } from 'arktype'

import type { ProviderModels, SessionContext } from './types.js'

/** pi-ai provider id for the official OpenAI API (API key and Sign in with ChatGPT). */
const OPENAI = 'openai'

/** Official OpenAI model list endpoint used for Sign in with ChatGPT catalogs. */
const OPENAI_MODELS_URL = 'https://api.openai.com/v1/models'

/** Bound on each official `/v1/models` attempt (no hanging picker/default). */
const OPENAI_MODELS_TIMEOUT_MS = 10_000

/**
 * Never the automatic default on the Sign in with ChatGPT route, even when it
 * is first or alone in the account catalog; the learner may still pick it
 * explicitly when the account lists it.
 */
const CHAT_LATEST = 'chat-latest'

/** Wire shape of one official `/v1/models` row (id is the only field we need). */
const OfficialModel = type({ id: 'string' })

/** Wire shape of OpenAI's list-models payload; unknown fields are ignored. */
const OfficialModelsResponse = type({ data: OfficialModel.array() })

/** Whether this row is a Sign in with ChatGPT (openai OAuth) account. */
function isSiwcRow(row: StoredAuthCredential): boolean {
  return row.provider === OPENAI && row.credential.type === 'oauth'
}

/**
 * Display name for a catalog id: pi's static metadata when present, else the
 * slug itself (unknown SIWC-only models have no static name).
 */
function modelDisplayName(ctx: SessionContext, id: string): string {
  return ctx.models.getModel(OPENAI, id)?.name ?? id
}

/**
 * Parse and validate an official `/v1/models` JSON body at the trust boundary.
 * Rejects malformed payloads; keeps every id the account returned.
 */
function parseOfficialModels(ctx: SessionContext, body: unknown): ModelOption[] {
  const parsed = OfficialModelsResponse(body)
  if (parsed instanceof type.errors) {
    throw new Error(`OpenAI /v1/models response invalid: ${parsed.summary}`)
  }
  const seen = new Set<string>()
  const models: ModelOption[] = []
  for (const entry of parsed.data) {
    const id = entry.id.trim()
    if (!id || seen.has(id)) {
      continue
    }
    seen.add(id)
    models.push({ id, name: modelDisplayName(ctx, id) })
  }
  return models
}

/**
 * A valid OpenAI Responses model descriptor for streaming: pi's static entry
 * when the slug is known, otherwise a copy of an existing openai-responses
 * template with the account's slug (same baseUrl/api/compat as the provider).
 */
function resolveOpenAiChatModel(ctx: SessionContext, modelId: string): Model<Api> | undefined {
  const known = ctx.models.getModel(OPENAI, modelId)
  if (known) {
    return known
  }
  const template =
    ctx.models.getModel(OPENAI, 'gpt-4.1') ??
    ctx.models.getModels(OPENAI).find((model) => model.api === 'openai-responses') ??
    ctx.models.getModels(OPENAI)[0]
  if (!template) {
    return undefined
  }
  return {
    ...template,
    id: modelId,
    name: modelDisplayName(ctx, modelId),
    api: 'openai-responses',
    provider: OPENAI,
    baseUrl: template.baseUrl || 'https://api.openai.com/v1',
  }
}

/**
 * The chat {@link Model} for a selection on this account row: account catalog
 * resolution for SIWC (static metadata or synthesized Responses descriptor),
 * pi's static catalog for every other account.
 */
function resolveChatModel(
  ctx: SessionContext,
  row: StoredAuthCredential,
  modelId: string,
): Model<Api> | undefined {
  if (isSiwcRow(row)) {
    return resolveOpenAiChatModel(ctx, modelId)
  }
  return ctx.models.getModel(row.provider, modelId)
}

/**
 * One bounded GET of the official model list under a bearer access token.
 */
function fetchOfficialModels(access: string): Promise<Response> {
  return fetch(OPENAI_MODELS_URL, {
    headers: { Authorization: `Bearer ${access}` },
    signal: AbortSignal.timeout(OPENAI_MODELS_TIMEOUT_MS),
  })
}

/** The OAuth access token on a refreshed SIWC row, or throw. */
function siwcAccessToken(credential: StoredAuthCredential['credential']): string {
  if (credential.type !== 'oauth' || typeof credential.access !== 'string' || !credential.access) {
    throw new Error('Sign in with ChatGPT account has no access token')
  }
  return credential.access
}

/**
 * Fetches the Sign in with ChatGPT account's accessible catalog via the
 * official OpenAI `/v1/models` endpoint using that account's current access
 * token (refreshed first). A single 401 retries once after
 * `refreshIfNeeded(..., { rejectedAccess })` so a revoked token still inside
 * local expiry is forced through the durable refresher (and #101 re-login on
 * definitive failure) instead of stranding the chat on no-selection. Never
 * falls back to pi's static openai list; no retry loop beyond that one 401.
 */
async function fetchSiwcModels(
  ctx: SessionContext,
  row: StoredAuthCredential,
): Promise<ModelOption[]> {
  let current = await ctx.refresher.refreshIfNeeded(row)
  let access = siwcAccessToken(current.credential)
  let response = await fetchOfficialModels(access)
  if (response.status === 401) {
    // Access rejected while local expiry still looked valid: force refresh.
    current = await ctx.refresher.refreshIfNeeded(current, { rejectedAccess: access })
    access = siwcAccessToken(current.credential)
    response = await fetchOfficialModels(access)
  }
  if (!response.ok) {
    throw new Error(`OpenAI /v1/models failed: ${response.status}`)
  }
  return parseOfficialModels(ctx, await response.json())
}

/**
 * Models the picker and selection logic may offer for this account row.
 * SIWC: live official catalog for that credential only. Others: pi static list.
 */
async function modelsForAccount(
  ctx: SessionContext,
  row: StoredAuthCredential,
): Promise<ModelOption[]> {
  if (isSiwcRow(row)) {
    return fetchSiwcModels(ctx, row)
  }
  return ctx.models.getModels(row.provider).map((model) => ({ id: model.id, name: model.name }))
}

/**
 * Default model id for an account's catalog: SIWC skips `chat-latest` and
 * takes the first remaining id (undefined when the catalog is empty or only
 * `chat-latest`); every other account takes the provider catalog's first id.
 */
function defaultModelId(
  row: StoredAuthCredential,
  models: readonly { id: string }[],
): string | undefined {
  if (isSiwcRow(row)) {
    return models.find((model) => model.id !== CHAT_LATEST)?.id
  }
  return models[0]?.id
}

// One non-SIWC provider catalog entry. OpenAI API-key chat models are the
// static provider list (getAvailable only authenticates then returns
// getModels unfiltered), so the shared turn slot is left alone. Other
// providers may filter by credential and still need a slot write.
async function staticCatalogEntry(
  ctx: SessionContext,
  provider: string,
  row: StoredAuthCredential,
): Promise<ProviderModels> {
  if (provider === OPENAI) {
    return {
      provider,
      models: ctx.models.getModels(OPENAI).map((model) => ({ id: model.id, name: model.name })),
    }
  }
  // Slot write matches turn.swapIntoSlot; inlined to avoid a catalog↔turn cycle.
  await ctx.slot.modify(provider, () => Promise.resolve(row.credential as Credential))
  const models = await ctx.models.getAvailable(provider)
  return {
    provider,
    models: models.map((model) => ({ id: model.id, name: model.name })),
  }
}

// One SIWC account-scoped catalog entry (optional `account` on ProviderModels).
async function siwcCatalogEntry(
  ctx: SessionContext,
  row: StoredAuthCredential,
): Promise<ProviderModels | undefined> {
  try {
    const models = await fetchSiwcModels(ctx, row)
    return {
      provider: OPENAI,
      account: credentialAccountKey(row.provider, row.credential),
      models,
    }
  } catch {
    // Refresh definitive-failure soft-disables the row elsewhere; a failed
    // list leaves this account out of the picker rather than leaking static
    // openai models under its name.
    return undefined
  }
}

// Catalog entries for one provider: account-scoped SIWC rows first, then a
// single provider-wide entry when any non-SIWC account remains (API key).
async function catalogForProvider(
  ctx: SessionContext,
  provider: string,
): Promise<ProviderModels[]> {
  const rows = ctx.credentialStore.listAuthCredentials(provider)
  if (rows.length === 0) {
    return []
  }
  const siwcRows = rows.filter(isSiwcRow)
  const entries: ProviderModels[] = []
  const siwcEntries = await Promise.all(siwcRows.map((row) => siwcCatalogEntry(ctx, row)))
  for (const entry of siwcEntries) {
    if (entry) {
      entries.push(entry)
    }
  }
  const other = rows.find((row) => !isSiwcRow(row))
  if (other) {
    entries.push(await staticCatalogEntry(ctx, provider, other))
  }
  return entries
}

/**
 * The picker catalog: provider-wide entries for non-SIWC accounts (API key
 * and other providers), and one account-scoped entry per Sign in with ChatGPT
 * account from that account's official `/v1/models` list. Providers are
 * independent, so lookups run in parallel; Promise.all preserves provider order.
 */
async function listAvailableModels(ctx: SessionContext): Promise<ProviderModels[]> {
  const providers = [
    ...new Set(ctx.credentialStore.listAuthCredentials().map((row) => row.provider)),
  ]
  const groups = await Promise.all(providers.map((provider) => catalogForProvider(ctx, provider)))
  return groups.flat()
}

export { defaultModelId, isSiwcRow, listAvailableModels, modelsForAccount, resolveChatModel }
