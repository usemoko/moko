import { type } from 'arktype'
import type { ArkErrors, Type } from 'arktype'
import type { Context, Next } from 'hono'
import { createFactory } from 'hono/factory'

const factory = createFactory()

const JSON_CONTENT_TYPE = /^application\/(?:[a-z-]+\+)?json(?:;|$)/i

function failOnInvalid(
  result: { success: true } | { success: false; errors: ArkErrors },
  c: Context,
): Response | undefined {
  if (!result.success) {
    return c.json({ error: result.errors.summary }, 400)
  }
  return undefined
}

async function normalizeJsonBody(c: Context, next: Next): Promise<Response | undefined> {
  const contentType = c.req.header('Content-Type')
  const declaresJson = contentType !== undefined && JSON_CONTENT_TYPE.test(contentType)
  const text = await c.req.text()
  if (text.length === 0) {
    c.req.raw.headers.set('Content-Type', 'application/json')
    c.req.raw = new Request(c.req.raw, { method: c.req.method, body: 'null' })
    c.req.bodyCache = {}
    await next()
    return undefined
  }
  if (!declaresJson) {
    return c.json({ error: `expected an application/json request body (got ${contentType})` }, 400)
  }
  await next()
  return undefined
}

function checked<S extends Type>(schema: S, data: unknown): S['infer'] {
  const out = schema(data)
  if (out instanceof type.errors) {
    throw new Error(`off-contract payload: ${out.summary}`)
  }
  return out
}

// A 204 carries no body; built directly because Hono's c.body types require
// a null body argument. Wire-identical to c.body(null, 204): empty headers.
const noContent = (): Response => new Response(undefined, { status: 204 })

export { checked, factory, failOnInvalid, noContent, normalizeJsonBody }
