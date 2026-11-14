import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import React from 'react'
import ReactDOM from 'react-dom/client'

import { restoreAgentSession } from './lib/agent-auth'
import { restoreSession } from './lib/auth'
import { initDeepLink } from './lib/deep-link'
import { router } from './router'

const queryClient = new QueryClient()

// Stay signed in across restarts (keychain) and route moko:// deep links into
// the sign-in flow. Both no-op gracefully when there is nothing to do.
void restoreSession()
// Read the sidecar's provider accounts (the credential store is the
// sidecar's; the gui never holds credentials).
void restoreAgentSession()
void initDeepLink()

ReactDOM.createRoot(document.querySelector('#root') as HTMLElement).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </React.StrictMode>,
)
