import { describe, expect, it } from 'vite-plus/test'

import { micError } from '../src/lib/voice/mic-error'

const domError = (name: string) => new DOMException('nope', name)

describe('micError', () => {
  it('reads a refused permission as denied', () => {
    expect(micError(domError('NotAllowedError')).kind).toBe('denied')
    expect(micError(domError('SecurityError')).kind).toBe('denied')
  })

  it('reads a missing input device as no-device', () => {
    expect(micError(domError('NotFoundError')).kind).toBe('no-device')
    expect(micError(domError('OverconstrainedError')).kind).toBe('no-device')
  })

  it('reads a busy device as busy', () => {
    expect(micError(domError('NotReadableError')).kind).toBe('busy')
  })

  it('falls back to failed for anything else', () => {
    expect(micError(new Error('boom')).kind).toBe('failed')
    expect(micError('weird').kind).toBe('failed')
  })

  it('gives every kind a readable message', () => {
    for (const name of ['NotAllowedError', 'NotFoundError', 'NotReadableError', 'AbortError']) {
      expect(micError(domError(name)).message.length).toBeGreaterThan(10)
    }
  })
})
