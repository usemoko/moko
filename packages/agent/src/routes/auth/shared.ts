import type { Context } from 'hono'

/** Sentinel for "the request had no parseable JSON body". */
const NO_JSON_BODY = Symbol('no-json-body')

async function readJsonBody(c: Context): Promise<unknown> {
  try {
    return await c.req.json()
  } catch {
    return NO_JSON_BODY
  }
}

// A 204 carries no body; built directly because Hono's c.body types require
// a null body argument. Wire-identical to c.body(null, 204): empty headers.
const noContent = (): Response => new Response(undefined, { status: 204 })

export { NO_JSON_BODY, noContent, readJsonBody }
