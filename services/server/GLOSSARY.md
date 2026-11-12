# Server

The backend service that exposes the API and auth endpoints to the desktop app.

## Language

**Composition root**:
The single place where the server's modules are constructed once per process and wired together with their environment and dependencies.
_Avoid_: wiring, bootstrap, factory container

**Local mode**:
Running the server on the developer's machine with no cloud dependencies or credentials, so the app can be developed and tested offline.
_Avoid_: dev mode, local dev, emulation
