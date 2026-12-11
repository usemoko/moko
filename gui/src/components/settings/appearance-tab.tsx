import { Card } from '@moko/ui/components/card'
import { Label } from '@moko/ui/components/label'
import { RadioGroup, RadioGroupItem } from '@moko/ui/components/radio-group'
import { Check } from 'lucide-react'
import { useState } from 'react'

import {
  PALETTES,
  applyPalette,
  applyTheme,
  readPalette,
  readThemePreference,
  storePalette,
  storeThemePreference,
} from '../../lib/theme'
import type { Palette, ThemePreference } from '../../lib/theme'
import { SettingsCard, SettingsRow, SettingsSection } from './settings-section'

const MODES: { value: ThemePreference; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
]

function PalettePreview({ palette, dark }: { palette: Palette; dark: boolean }) {
  return (
    <span
      data-palette={palette}
      className={`flex h-16 w-full gap-1.5 overflow-hidden rounded-md border border-border bg-background p-2 ${dark ? 'dark' : ''}`}
      aria-hidden="true"
    >
      <span className="w-1/4 rounded-sm bg-sidebar" />
      <span className="flex flex-1 flex-col gap-1.5 rounded-sm border border-border bg-card p-1.5">
        <span className="h-1.5 w-3/4 rounded-full bg-foreground" />
        <span className="h-1.5 w-1/2 rounded-full bg-muted-foreground" />
        <span className="mt-auto h-2.5 w-8 self-end rounded-sm bg-primary" />
      </span>
    </span>
  )
}

function PalettePicker({ dark }: { dark: boolean }) {
  const [palette, setPalette] = useState<Palette>(readPalette)
  const choose = (next: Palette): void => {
    setPalette(next)
    storePalette(next)
    applyPalette(next)
  }
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3" role="group" aria-label="Theme">
      {PALETTES.map((option) => {
        const selected = option.value === palette
        return (
          <Card
            key={option.value}
            size="sm"
            render={<button type="button" aria-pressed={selected} />}
            onClick={() => choose(option.value)}
            className={`gap-2 px-3 ${selected ? 'border-primary hover:border-primary' : ''}`}
          >
            <PalettePreview palette={option.value} dark={dark} />
            <span className="flex items-center justify-between text-ui">
              {option.label}
              {selected ? (
                <Check size={14} strokeWidth={2} className="text-primary" aria-hidden="true" />
              ) : undefined}
            </span>
          </Card>
        )
      })}
    </div>
  )
}

export function AppearanceTab() {
  const [mode, setMode] = useState<ThemePreference>(readThemePreference)
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  const handleMode = (value: unknown) => {
    const pref = value as ThemePreference
    setMode(pref)
    storeThemePreference(pref)
    applyTheme(pref)
    setDark(document.documentElement.classList.contains('dark'))
  }
  return (
    <div className="flex flex-col gap-8">
      <SettingsSection title="Mode" description="Follow your system, or keep Moko light or dark.">
        <SettingsCard>
          <SettingsRow
            title={<span id="mode-label">Color mode</span>}
            control={
              <RadioGroup
                value={mode}
                onValueChange={handleMode}
                aria-labelledby="mode-label"
                className="flex gap-4"
              >
                {MODES.map((option) => (
                  <Label key={option.value} className="flex items-center gap-2 text-ui">
                    <RadioGroupItem value={option.value} />
                    {option.label}
                  </Label>
                ))}
              </RadioGroup>
            }
          />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title="Theme" description="The palette used across Moko.">
        <PalettePicker dark={dark} />
      </SettingsSection>
    </div>
  )
}
