import { getCurrent, onOpenUrl } from '@tauri-apps/plugin-deep-link'

import { handleDeepLink } from './auth-flow'

/**
 * Wires the OS deep link delivery into the sign-in flow. `getCurrent` covers
 * a link that launched the app; `onOpenUrl` covers links received while
 * running (forwarded from a second process by the single-instance plugin).
 * Both no-op unless a sign-in flow is pending.
 */
async function initDeepLink(): Promise<void> {
  const current = await getCurrent()
  if (current?.length) {
    void handleDeepLink(current[0])
  }
  await onOpenUrl((urls) => {
    if (urls[0]) {
      void handleDeepLink(urls[0])
    }
  })
}

export { initDeepLink }
