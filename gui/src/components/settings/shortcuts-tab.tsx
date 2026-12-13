import { Kbd } from '@moko/ui/components/kbd'

import { isMacPlatform } from '../use-global-shortcuts'
import { VOICE_SHORTCUT } from '../voice/voice-shortcut'
import { SettingsCard, SettingsSection } from './settings-section'

const MOD = isMacPlatform() ? '⌘' : 'Ctrl'

const SHORTCUTS: { keys: string; action: string }[] = [
  { keys: `${MOD}K`, action: 'Command palette' },
  { keys: `${MOD}N`, action: 'New chat' },
  { keys: `${MOD}B`, action: 'Toggle sidebar' },
  { keys: 'Enter', action: 'Send' },
  { keys: 'Shift+Enter', action: 'New line' },
  { keys: VOICE_SHORTCUT, action: 'Toggle voice input' },
  { keys: `${MOD}↵`, action: 'Submit practice response' },
  { keys: 'Esc', action: 'Stop reply / close panel / exit practice' },
]

export function ShortcutsTab() {
  return (
    <SettingsSection title="Keyboard shortcuts">
      <SettingsCard>
        <dl className="flex flex-col divide-y divide-border">
          {SHORTCUTS.map((shortcut) => (
            <div
              key={shortcut.action}
              className="flex items-center justify-between gap-4 px-4 py-3"
            >
              <dt className="text-ui">{shortcut.action}</dt>
              <dd>
                <Kbd>{shortcut.keys}</Kbd>
              </dd>
            </div>
          ))}
        </dl>
      </SettingsCard>
    </SettingsSection>
  )
}
