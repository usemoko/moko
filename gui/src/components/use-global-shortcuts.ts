import { useEffect } from 'react'

export function isMacPlatform(): boolean {
  return typeof navigator !== 'undefined' && navigator.platform.includes('Mac')
}

export interface GlobalShortcutHandlers {
  onPalette: () => void
  onNewChat: () => void
  onSettings: () => void
}

function handlerFor(key: string, handlers: GlobalShortcutHandlers): (() => void) | undefined {
  if (key === 'n') return handlers.onNewChat
  if (key === ',') return handlers.onSettings
  return undefined
}

export function useGlobalShortcuts(handlers: GlobalShortcutHandlers): void {
  const { onPalette, onNewChat, onSettings } = handlers

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      const mod = isMacPlatform() ? event.metaKey : event.ctrlKey
      if (!mod || event.altKey || event.shiftKey) return
      const key = event.key.toLowerCase()
      if (key === 'k') {
        event.preventDefault()
        onPalette()
        return
      }
      if (event.defaultPrevented) return
      const run = handlerFor(key, { onPalette, onNewChat, onSettings })
      if (run) {
        event.preventDefault()
        run()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onPalette, onNewChat, onSettings])
}
