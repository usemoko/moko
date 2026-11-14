import { type } from 'arktype'
import type { ArkErrors, Type } from 'arktype'
import type { Context, Next } from 'hono'
import { createFactory } from 'hono/factory'

/**
 * Shared route-building pieces for the sidecar's HTTP surface: the hono
 * factory every handler tuple is built with, the request-body normalizer
 * and arktype-validator hooks that enforce the shared contract at each
 * route boundary, and the wire-output checker. Replaces the per-route
 * hand-rolled JSON parsers (spec #22, ticket #31).
 */

/** The single factory the sidecar's route-handler tuples are created with. */
const factory = createFactory()

const JSON_CONTENT_TYPE = /^application\/(?:[a-z-]+\+)?json(?:;|$)/i

/**
 * The arktype-validator hook every route uses: a failed validation becomes
 * the sidecar's uniform 400 envelope carrying arktype's own message — never
 * a 500, never the validator middleware's default `{success: false}` shape.
 *
 * @param result - the validator's success/failure pair.
 * @param c - the hono context (for building the error response).
 * @returns the 400 response, or `undefined` to let the route handler run.
 */
function failOnInvalid(
  result: { success: true } | { success: false; errors: ArkErrors },
  c: Context,
): Response | undefined {
  if (!result.success) {
    return c.json({ error: result.errors.summary }, 400)
  }
  return undefined
}

/**
 * Normalizes the JSON request body for every body-accepting POST route
 * before the arktype validator runs on it. It reads the body text once
 * through hono's own `c.req.text()` — empty on both transports the sidecar
 * answers to (`app.request` reports a null body; `@hono/node-server` hands
 * every real HTTP POST an empty stream) — and branches on that:
 *
 * - Genuinely absent/empty body: the raw headers are mutated to declare
 *   `Content-Type: application/json` and `c.req.raw` is replaced with a
 *   `new Request(...)` carrying the literal `null` body and the original
 *   method, with hono's body cache reset. This one allocation is required:
 *   hono's `c.req.json()` always parses the cached *text* and never reads
 *   its own json cache, so the absent-body default can only reach the
 *   validator through real parseable text on a request whose method is
 *   kept explicit (a `Request` with a body infers PUT, failing lint).
 *   The optional-body schemas accept the `null` as their day-one absent
 *   default; required-body schemas reject it with the usual arktype 400;
 *   the body-less cancel route never reads it.
 * - Nonempty body without a JSON declaration: a 400 explaining so — never
 *   the absent-body default. A supplied body is never mistaken for absence.
 * - Nonempty body declaring JSON: nothing further here. The validator's
 *   own parse is the single JSON.parse (`@hono/arktype-validator` remains
 *   the sole schema enforcement), and its HTTPException on malformed JSON
 *   is mapped to the `{error}` 400 envelope by the app-level onError.
 *
 * @param c - the hono context.
 * @param next - the next middleware/handler in the chain.
 * @returns the 400 response for an unusable supplied body, else `undefined`.
 */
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

/**
 * Validates an internally-built payload against the shared contract before
 * it goes on the wire (a response body or an SSE `data:` line). A failure
 * is a sidecar bug, not a request error — thrown so it surfaces loudly in
 * the stream's error path instead of emitting a drifted frame.
 *
 * @param schema - the shared contract schema to validate against.
 * @param data - the payload as built internally.
 * @returns the validated payload, typed by the schema.
 */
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
