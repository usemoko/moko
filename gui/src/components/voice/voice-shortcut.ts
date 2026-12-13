import { isMacPlatform } from '../use-global-shortcuts'

export const VOICE_SHORTCUT = `${isMacPlatform() ? '⌥' : 'Alt'}+Space`

export function isVoiceShortcut(event: KeyboardEvent): boolean {
  return event.altKey && !event.ctrlKey && !event.metaKey && event.code === 'Space'
}
