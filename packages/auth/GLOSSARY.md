# Auth

The package that owns sign-in, sessions, and the token handoff to the desktop app.

## Language

**Handoff code**:
A single-use, short-lived code minted after browser sign-in and delivered to the app via deep link, bound to a challenge only the initiating app can answer; exchanging it yields the session token.
_Avoid_: auth code (ambiguous with the OAuth authorization code), deep-link token, one-time password
