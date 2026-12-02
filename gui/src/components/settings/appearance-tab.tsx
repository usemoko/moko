import { Label } from '@moko/ui/components/label'
import { RadioGroup, RadioGroupItem } from '@moko/ui/components/radio-group'
import { useState } from 'react'

import { applyTheme, readThemePreference, storeThemePreference } from '../../lib/theme'
import type { ThemePreference } from '../../lib/theme'

const OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
]

export function AppearanceTab() {
  const [theme, setTheme] = useState<ThemePreference>(readThemePreference)
  const handleChange = (value: unknown) => {
    const pref = value as ThemePreference
    setTheme(pref)
    storeThemePreference(pref)
    applyTheme(pref)
  }
  return (
    <section className="flex flex-col gap-3" aria-labelledby="theme-label">
      <h3 id="theme-label" className="text-heading">
        Theme
      </h3>
      <RadioGroup value={theme} onValueChange={handleChange} aria-labelledby="theme-label">
        {OPTIONS.map((option) => (
          <Label key={option.value} className="text-ui flex items-center gap-2">
            <RadioGroupItem value={option.value} />
            {option.label}
          </Label>
        ))}
      </RadioGroup>
    </section>
  )
}
