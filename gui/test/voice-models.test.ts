import { describe, expect, it } from 'vite-plus/test'

import { applyDownloadEvent, formatBytes } from '../src/lib/voice/models'

describe('applyDownloadEvent', () => {
  it('tracks progress for a model while it downloads', () => {
    const next = applyDownloadEvent(
      {},
      { id: 'parakeet-v3', stage: 'downloading', downloaded: 50, total: 200, error: null },
    )
    expect(next).toEqual({
      'parakeet-v3': { stage: 'downloading', downloaded: 50, total: 200, fraction: 0.25 },
    })
  })

  it('forgets a model once its download finishes or is cancelled', () => {
    const downloading = {
      a: { stage: 'downloading', downloaded: 1, total: 2, fraction: 0.5 },
      b: { stage: 'verifying', downloaded: 2, total: 2, fraction: 1 },
    } as const
    const afterDone = applyDownloadEvent(downloading, {
      id: 'a',
      stage: 'done',
      downloaded: 2,
      total: 2,
      error: null,
    })
    expect(afterDone).toEqual({ b: downloading.b })
    expect(
      applyDownloadEvent(afterDone, {
        id: 'b',
        stage: 'cancelled',
        downloaded: 0,
        total: 2,
        error: null,
      }),
    ).toEqual({})
  })

  it('keeps a failed download with its error so it can be retried', () => {
    const next = applyDownloadEvent(
      { a: { stage: 'downloading', downloaded: 1, total: 4, fraction: 0.25 } },
      { id: 'a', stage: 'failed', downloaded: 0, total: 4, error: 'Checksum mismatch' },
    )
    expect(next).toEqual({
      a: { stage: 'failed', downloaded: 0, total: 4, fraction: 0, error: 'Checksum mismatch' },
    })
  })
})

describe('formatBytes', () => {
  it('shows sizes in decimal units, with one decimal only for GB', () => {
    expect(formatBytes(487_000_000)).toBe('487 MB')
    expect(formatBytes(1_620_000_000)).toBe('1.6 GB')
    expect(formatBytes(2_000_000_000)).toBe('2 GB')
    expect(formatBytes(900)).toBe('900 B')
    expect(formatBytes(12_400)).toBe('12 KB')
  })
})
