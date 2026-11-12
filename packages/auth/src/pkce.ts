/**
 * Shared PKCE primitives for the desktop sign-in handoff (RFC 7636 S256).
 * Pure WebCrypto — safe to import from both the server (better-auth plugin)
 * and the desktop GUI (no server dependencies are pulled in).
 */

/** Base64url-encode raw bytes (no padding).
 * @param {ArrayBuffer | Uint8Array} buffer - the bytes to encode.
 * @returns {string} base64url-encoded string.
 */
function base64url(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)
  let binary = ''
  for (const byte of bytes) {
    binary += String.fromCodePoint(byte)
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '')
}

/**
 * RFC 7636 S256 challenge: base64url(SHA-256(verifier)). The desktop app
 * computes the same challenge over its verifier; the server stores only the
 * challenge, so an intercepted handoff code is useless without the verifier.
 *
 * @param {string} verifier - the PKCE verifier.
 * @returns {Promise<string>} the base64url-encoded challenge.
 */
async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return base64url(digest)
}

export { base64url, pkceChallenge }
