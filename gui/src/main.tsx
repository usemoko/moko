import { RouterProvider } from '@tanstack/react-router'
import React from 'react'
import ReactDOM from 'react-dom/client'

import { restoreAgentSession } from './lib/agent-auth'
import { router } from './router'

// Read the sidecar's provider accounts (the credential store is the
// sidecar's; the gui never holds credentials). The in-memory learning
// prototype deliberately has no sidecar dependency.
const learningPrototype =
  import.meta.env.DEV && new URLSearchParams(globalThis.location.search).has('__variant')
if (!learningPrototype) {
  void restoreAgentSession()
}

ReactDOM.createRoot(document.querySelector('#root') as HTMLElement).render(
  <React.StrictMode>
    <RouterProvider router={router} />
  </React.StrictMode>,
)
