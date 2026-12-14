const SETTINGS_TABS = [
  'accounts',
  'teaching',
  'execution',
  'voice',
  'appearance',
  'shortcuts',
] as const
type SettingsTab = (typeof SETTINGS_TABS)[number]

export function parseSettingsTab(value: unknown): SettingsTab {
  return SETTINGS_TABS.find((tab) => tab === value) ?? 'accounts'
}

export function validateSettingsSearch(search: { tab?: unknown }): { tab?: SettingsTab } {
  return { tab: parseSettingsTab(search.tab) }
}
