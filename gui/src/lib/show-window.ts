import { invoke, isTauri } from '@tauri-apps/api/core'

export function showWindowAfterFirstPaint(): void {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      document.documentElement.style.removeProperty('background')
      if (isTauri()) invoke('show_main_window').catch(() => undefined)
    }),
  )
}
