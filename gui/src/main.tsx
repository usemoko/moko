import '@moko/ui/globals.css'
import { RouterProvider } from '@tanstack/react-router'
import React from 'react'
import ReactDOM from 'react-dom/client'

import { restoreAgentSession } from './lib/agent-auth'
import { router } from './router'

const colorScheme = window.matchMedia('(prefers-color-scheme: dark)')
const applyColorScheme = ({ matches }: MediaQueryList | MediaQueryListEvent) => {
  document.documentElement.classList.toggle('dark', matches)
}
applyColorScheme(colorScheme)
colorScheme.addEventListener('change', applyColorScheme)

// Read the sidecar's provider accounts (the credential store is the
// sidecar's; the gui never holds credentials).
void restoreAgentSession()

ReactDOM.createRoot(document.querySelector('#root') as HTMLElement).render(
  <React.StrictMode>
    <RouterProvider router={router} />
  </React.StrictMode>,
)
