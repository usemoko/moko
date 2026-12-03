import { getSupportedThinkingLevels } from '@earendil-works/pi-ai'
import type { Api, Credential, Model } from '@earendil-works/pi-ai'
import { credentialAccountKey } from '@moko/agent-auth'
import type { StoredAuthCredential } from '@moko/agent-auth'
import type { ModelOption } from '@moko/agent-contract'
import { type } from 'arktype'

import type { ProviderModels, SessionContext } from './types.js'

const OPENAI = 'openai'

const OPENAI_MODELS_URL = 'https://api.openai.com/v1/models'

const OPENAI_MODELS_TIMEOUT_MS = 10_000

const CHAT_LATEST = 'chat-latest'

const OfficialModel = type({ id: 'string' })

const OfficialModelsResponse = type({ data: OfficialModel.array() })

function isSiwcRow(row: StoredAuthCredential): boolean {
  return row.provider === OPENAI && row.credential.type === 'oauth'
}

function modelDisplayName(ctx: SessionContext, id: string): string {
  return ctx.models.getModel(OPENAI, id)?.name ?? id
}

function modelOption(model: Model<Api>): ModelOption {
  const levels = getSupportedThinkingLevels(model)
  return {
    id: model.id,
    name: model.name,
    ...(levels.some((level) => level !== 'off') ? { reasoningLevels: levels } : {}),
  }
}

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
    const known = ctx.models.getModel(OPENAI, id)
    models.push(known ? modelOption(known) : { id, name: id })
  }
  return models
}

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

function fetchOfficialModels(access: string): Promise<Response> {
  return fetch(OPENAI_MODELS_URL, {
    headers: { Authorization: `Bearer ${access}` },
    signal: AbortSignal.timeout(OPENAI_MODELS_TIMEOUT_MS),
  })
}

function siwcAccessToken(credential: StoredAuthCredential['credential']): string {
  if (credential.type !== 'oauth' || typeof credential.access !== 'string' || !credential.access) {
    throw new Error('Sign in with ChatGPT account has no access token')
  }
  return credential.access
}

async function fetchSiwcModels(
  ctx: SessionContext,
  row: StoredAuthCredential,
): Promise<ModelOption[]> {
  let current = await ctx.refresher.refreshIfNeeded(row)
  let access = siwcAccessToken(current.credential)
  let response = await fetchOfficialModels(access)
  if (response.status === 401) {
    current = await ctx.refresher.refreshIfNeeded(current, { rejectedAccess: access })
    access = siwcAccessToken(current.credential)
    response = await fetchOfficialModels(access)
  }
  if (!response.ok) {
    throw new Error(`OpenAI /v1/models failed: ${response.status}`)
  }
  return parseOfficialModels(ctx, await response.json())
}

async function modelsForAccount(
  ctx: SessionContext,
  row: StoredAuthCredential,
): Promise<ModelOption[]> {
  if (isSiwcRow(row)) {
    return fetchSiwcModels(ctx, row)
  }
  return ctx.models.getModels(row.provider).map(modelOption)
}

function defaultModelId(
  row: StoredAuthCredential,
  models: readonly { id: string }[],
): string | undefined {
  if (isSiwcRow(row)) {
    return models.find((model) => model.id !== CHAT_LATEST)?.id
  }
  return models[0]?.id
}

async function staticCatalogEntry(
  ctx: SessionContext,
  provider: string,
  row: StoredAuthCredential,
): Promise<ProviderModels> {
  if (provider === OPENAI) {
    return {
      provider,
      models: ctx.models.getModels(OPENAI).map(modelOption),
    }
  }
  await ctx.slot.modify(provider, () => Promise.resolve(row.credential as Credential))
  const models = await ctx.models.getAvailable(provider)
  return {
    provider,
    models: models.map(modelOption),
  }
}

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
    return undefined
  }
}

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

async function listAvailableModels(ctx: SessionContext): Promise<ProviderModels[]> {
  const providers = [
    ...new Set(ctx.credentialStore.listAuthCredentials().map((row) => row.provider)),
  ]
  const groups = await Promise.all(providers.map((provider) => catalogForProvider(ctx, provider)))
  return groups.flat()
}

export { defaultModelId, isSiwcRow, listAvailableModels, modelsForAccount, resolveChatModel }
