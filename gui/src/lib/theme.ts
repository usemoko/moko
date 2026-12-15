import { invoke, isTauri } from '@tauri-apps/api/core'

export type ThemePreference = 'system' | 'light' | 'dark'

export const THEME_KEY = 'moko.theme'

export function readThemePreference(): ThemePreference {
  try {
    const stored = localStorage.getItem(THEME_KEY)
    return stored === 'light' || stored === 'dark' ? stored : 'system'
  } catch {
    return 'system'
  }
}

export function storeThemePreference(pref: ThemePreference): void {
  try {
    localStorage.setItem(THEME_KEY, pref)
  } catch {
    return
  }
}

export function applyTheme(pref: ThemePreference): void {
  const systemDark =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  document.documentElement.classList.toggle(
    'dark',
    pref === 'dark' || (pref === 'system' && systemDark),
  )
  syncWindowBackground()
}

let sentBackground: string | undefined
let backgroundTimer: ReturnType<typeof setTimeout> | undefined

function resolvedBackground(): string | undefined {
  const token = getComputedStyle(document.documentElement).getPropertyValue('--background').trim()
  const context = document.createElement('canvas').getContext('2d')
  if (token === '' || context === null || !CSS.supports('color', token)) return undefined
  context.fillStyle = token
  return context.fillStyle
}

function syncWindowBackground(): void {
  if (!isTauri() || backgroundTimer !== undefined) return
  backgroundTimer = setTimeout(() => {
    backgroundTimer = undefined
    const color = resolvedBackground()
    if (color === undefined || color === sentBackground) return
    sentBackground = color
    invoke('set_window_background', { color }).catch(() => {
      sentBackground = undefined
    })
  }, 0)
}

export const PALETTES = [
  { value: 'default', label: 'Default' },
  { value: 'obsidian', label: 'Obsidian' },
  { value: 'gruvbox', label: 'Gruvbox' },
  { value: 'kanagawa', label: 'Kanagawa' },
  { value: 'claude', label: 'Claude' },
] as const

export type Palette = (typeof PALETTES)[number]['value']

export const PALETTE_KEY = 'moko.palette'

function isPalette(value: unknown): value is Palette {
  return PALETTES.some((palette) => palette.value === value)
}

export function readPalette(): Palette {
  try {
    const stored = localStorage.getItem(PALETTE_KEY)
    return isPalette(stored) ? stored : 'default'
  } catch {
    return 'default'
  }
}

export function storePalette(palette: Palette): void {
  try {
    localStorage.setItem(PALETTE_KEY, palette)
  } catch {
    return
  }
}

export function applyPalette(palette: Palette): void {
  document.documentElement.dataset.palette = palette
  syncWindowBackground()
}
