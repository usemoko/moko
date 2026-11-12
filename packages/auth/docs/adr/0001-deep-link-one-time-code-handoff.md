# Deep-link one-time-code handoff for desktop sign-in

After the browser completes GitHub sign-in, the server does not put the session token in the `moko://` redirect. Instead it mints a single-use, short-lived (~60s) code bound to a client-generated PKCE-style challenge and redirects with only that code; the app then exchanges code + verifier for the bearer token over HTTPS.

## Reason

A deep link transits OS URL handlers, which are observable and loggable by other processes; a long-lived session credential must never appear there. The one-time code is worthless to an interceptor: it expires in about a minute, works exactly once, and is useless without the verifier that never left the app.

## Considered Options

- **Token directly in the deep-link URL**: rejected. URLs leak through OS URL-handler registration, browser history, and logs; a bearer token in a URL is a long-lived credential in all of them.
- **Better-auth device-flow plugin**: rejected. Its approval pages are web pages, and moko has no web frontend to host them — the approval UI would have to be built from scratch anyway, at which point the plugin buys nothing.
- **One-time-code handoff (chosen)**: two small custom endpoints (mint, exchange) on top of standard library behavior; everything else about the flow remains library code.

## Consequences

The custom auth surface is exactly these two endpoints, and their security properties (single-use, expiry, challenge binding) must be covered by integration tests so they cannot rot silently.
