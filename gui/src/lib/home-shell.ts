import { invoke, isTauri } from '@tauri-apps/api/core'

const SHELL_KEY = 'moko:shell'
const PRERENDERED = 'data-prerendered'

function currentBuild(): string | undefined {
  return document.querySelector('script[type="module"][src]')?.getAttribute('src') ?? undefined
}

export function saveHomeShell(): void {
  const build = currentBuild()
  const root = document.querySelector('#root')
  if (import.meta.env.DEV || build === undefined || root === null) return
  try {
    localStorage.setItem(SHELL_KEY, JSON.stringify({ build, html: root.innerHTML }))
  } catch {
    return
  }
}

export function showWindow(): void {
  if (isTauri()) invoke('show_main_window').catch(() => undefined)
}

export function finishBoot(): void {
  document.documentElement.removeAttribute(PRERENDERED)
  showWindow()
}
