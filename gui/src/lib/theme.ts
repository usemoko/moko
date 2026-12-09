export type ThemePreference = 'system' | 'light' | 'dark'

const STORAGE_KEY = 'moko.theme'

export function readThemePreference(): ThemePreference {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    return stored === 'light' || stored === 'dark' ? stored : 'system'
  } catch {
    return 'system'
  }
}

export function storeThemePreference(pref: ThemePreference): void {
  try {
    localStorage.setItem(STORAGE_KEY, pref)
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
}

export const PALETTES = [
  { value: 'default', label: 'Default' },
  { value: 'obsidian', label: 'Obsidian' },
  { value: 'gruvbox', label: 'Gruvbox' },
  { value: 'kanagawa', label: 'Kanagawa' },
  { value: 'claude', label: 'Claude' },
] as const

export type Palette = (typeof PALETTES)[number]['value']

const PALETTE_KEY = 'moko.palette'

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
}
