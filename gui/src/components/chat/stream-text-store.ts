import { useEffect, useState } from 'react'

type Listener = () => void

export interface StreamTextStore {
  get: () => string | undefined
  set: (value: string | undefined) => void
  append: (delta: string) => void
  subscribe: (listener: Listener) => () => void
}

function onNextFrame(run: () => void): () => void {
  if (typeof requestAnimationFrame === 'function') {
    const frame = requestAnimationFrame(run)
    return () => cancelAnimationFrame(frame)
  }
  const timer = setTimeout(run, 16)
  return () => clearTimeout(timer)
}

export function createStreamTextStore(): StreamTextStore {
  let text: string | undefined
  let pending = ''
  let cancelFlush: (() => void) | undefined
  const listeners = new Set<Listener>()
  const notify = (): void => {
    for (const listener of listeners) listener()
  }
  const flush = (): void => {
    cancelFlush = undefined
    text = (text ?? '') + pending
    pending = ''
    notify()
  }
  return {
    get: () => text,
    set(value) {
      cancelFlush?.()
      cancelFlush = undefined
      pending = ''
      text = value
      notify()
    },
    append(delta) {
      pending += delta
      cancelFlush ??= onNextFrame(flush)
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

export function useStreamText(store: StreamTextStore): string | undefined {
  const [text, setText] = useState(store.get)
  useEffect(() => {
    const sync = (): void => setText(store.get())
    sync()
    return store.subscribe(sync)
  }, [store])
  return text
}
