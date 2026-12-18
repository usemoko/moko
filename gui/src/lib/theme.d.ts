export type ThemePreference = 'system' | 'light' | 'dark'
export declare const THEME_KEY = 'moko.theme'
export declare function readThemePreference(): ThemePreference
export declare function storeThemePreference(pref: ThemePreference): void
export declare function applyTheme(pref: ThemePreference): void
export declare const PALETTES: readonly [
  {
    readonly value: 'default'
    readonly label: 'Default'
  },
  {
    readonly value: 'obsidian'
    readonly label: 'Obsidian'
  },
  {
    readonly value: 'gruvbox'
    readonly label: 'Gruvbox'
  },
  {
    readonly value: 'kanagawa'
    readonly label: 'Kanagawa'
  },
  {
    readonly value: 'claude'
    readonly label: 'Claude'
  },
]
export type Palette = (typeof PALETTES)[number]['value']
export declare const PALETTE_KEY = 'moko.palette'
export declare function readPalette(): Palette
export declare function storePalette(palette: Palette): void
export declare function applyPalette(palette: Palette): void
