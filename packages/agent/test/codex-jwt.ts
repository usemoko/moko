/**
 * JWT identity fixtures for the OpenAI Codex tests: unsigned JWTs in the
 * exact shape auth.openai.com issues, so pi's account-id extraction and the
 * vendored identity decode both have their recorded fixture. The identity
 * decode never verifies signatures.
 */

/** The JWT claim path carrying the ChatGPT workspace/plan claims. */
const CODEX_AUTH_CLAIM = 'https://api.openai.com/auth'
/** The JWT claim path carrying the profile email. */
const CODEX_PROFILE_CLAIM = 'https://api.openai.com/profile'

// One unsigned JWT segment: base64url-encoded JSON.
function jwtSegment(value: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url')
}

/**
 * Builds an unsigned JWT fixture: base64url header.payload.signature
 * segments, no signature material.
 *
 * @param {Record<string, unknown>} payload - the JWT payload claims.
 * @returns {string} the JWT string.
 */
function unsignedJwt(payload: Record<string, unknown>): string {
  return `${jwtSegment({ alg: 'none', typ: 'JWT' })}.${jwtSegment(payload)}.`
}

/**
 * A Codex access-token JWT fixture carrying the ChatGPT workspace/plan
 * claims and the profile email, as auth.openai.com issues them.
 *
 * @param {object} [identity] - claim overrides.
 * @param {string} [identity.accountId] - the chatgpt_account_id claim.
 * @param {string} [identity.email] - the profile email claim.
 * @param {string} [identity.planType] - the chatgpt_plan_type claim.
 * @returns {string} the access-token JWT.
 */
function codexAccessToken(
  identity: { accountId?: string; email?: string; planType?: string } = {},
): string {
  const { accountId = 'chatgpt-acc-1', email = 'Ada@Example.com ', planType = 'Plus' } = identity
  return unsignedJwt({
    exp: 1_800_000_000,
    [CODEX_AUTH_CLAIM]: { chatgpt_account_id: accountId, chatgpt_plan_type: planType },
    [CODEX_PROFILE_CLAIM]: { email },
  })
}

/**
 * A successful Codex token endpoint response; the access token is a JWT so
 * pi-ai's account-id extraction and the vendored identity decode both have
 * their recorded fixture.
 *
 * @param {string} accessJwt - the access token (a JWT).
 * @param {string} refreshToken - the refresh token to return.
 * @returns {Response} the JSON token response.
 */
function codexTokenResponse(accessJwt: string, refreshToken: string): Response {
  return Response.json(
    { access_token: accessJwt, refresh_token: refreshToken, expires_in: 3600 },
    { status: 200 },
  )
}

export { codexAccessToken, codexTokenResponse, unsignedJwt, CODEX_AUTH_CLAIM, CODEX_PROFILE_CLAIM }
