import { invoke, isTauri } from '@tauri-apps/api/core'

import { HOME_PREPAINT_KEY, PRERENDERED_ATTRIBUTE } from './boot-markers'
import { writeSnapshot } from './startup-snapshot'

const MESSAGE_BOX = 'textarea[aria-label="Message"]'

export interface PrepaintDraft {
  text: string
  selectionStart: number
  selectionEnd: number
  focused: boolean
}

let box: HTMLTextAreaElement | undefined
let focused = false

export function capturePrepaint(): void {
  if (!document.documentElement.hasAttribute(PRERENDERED_ATTRIBUTE)) return
  const found = document.querySelector<HTMLTextAreaElement>(`#root ${MESSAGE_BOX}`)
  if (found === null) return
  box = found
  focused = document.activeElement === found
  found.addEventListener('focus', () => {
    focused = true
  })
  found.addEventListener('blur', () => {
    if (found.isConnected) focused = false
  })
}

export function readPrepaintDraft(): PrepaintDraft | undefined {
  if (box === undefined || (box.value === '' && !focused)) return undefined
  return {
    text: box.value,
    selectionStart: box.selectionStart,
    selectionEnd: box.selectionEnd,
    focused,
  }
}

export function forgetPrepaintDraft(): void {
  box = undefined
  focused = false
}

export function saveHomePrepaint(): void {
  const root = document.querySelector('#root')
  if (import.meta.env.DEV || root === null) return
  const copy = root.cloneNode(true)
  if (!(copy instanceof Element)) return
  for (const message of copy.querySelectorAll(MESSAGE_BOX)) message.textContent = ''
  writeSnapshot(HOME_PREPAINT_KEY, copy.innerHTML)
}

export function finishBoot(): void {
  document.documentElement.removeAttribute(PRERENDERED_ATTRIBUTE)
  if (isTauri()) invoke('show_main_window').catch(() => undefined)
}
