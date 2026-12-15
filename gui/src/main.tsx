import '@moko/ui/globals.css'
import { ChatEvent } from '@moko/agent-contract'
import { RouterProvider } from '@tanstack/react-router'
import React from 'react'
import ReactDOM from 'react-dom/client'

import { restoreAgentSession } from './lib/agent-auth'
import { capturePrepaint, finishBoot } from './lib/home-prepaint'
import { applyPalette, applyTheme, readPalette, readThemePreference } from './lib/theme'
import { whenIdle } from './lib/when-idle'
import { router } from './router'

applyTheme(readThemePreference())
applyPalette(readPalette())
window
  .matchMedia('(prefers-color-scheme: dark)')
  .addEventListener('change', () => applyTheme(readThemePreference()))

void restoreAgentSession()

capturePrepaint()
const stopWatchingBoot = router.subscribe('onRendered', () => {
  stopWatchingBoot()
  finishBoot()
})

ReactDOM.createRoot(document.querySelector('#root') as HTMLElement).render(
  <React.StrictMode>
    <RouterProvider router={router} />
  </React.StrictMode>,
)

whenIdle(() => void ChatEvent.expression)
