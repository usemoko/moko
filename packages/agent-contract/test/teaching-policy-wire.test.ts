import { describe, it } from 'vite-plus/test'

import { PolicyOverrideBody, TagChangeResult, TeachingPolicyView } from '../src/teaching-policy'
import { expectRejected, expectRoundTrip } from './roundtrip'

const VIEW = {
  scope: { kind: 'project', id: '550e8400-e29b-41d4-a716-446655440010' },
  snapshotId: '11111111-1111-4111-8111-111111111111',
  schemaVersion: 'policy-v1',
  tags: ['log-replication'],
  dials: [
    {
      dial: 'hint_start',
      levels: ['worked_step', 'method', 'nudge'],
      learnerOnlyLevels: [],
      defaultLevel: 'method',
      level: 'method',
      source: 'default',
      citedIds: [],
      locked: false,
      override: null,
      tags: [
        {
          tag: 'log-replication',
          level: 'worked_step',
          source: 'adapted',
          citedIds: ['a1', 'a2'],
          locked: false,
        },
      ],
    },
  ],
  changes: [
    {
      snapshotId: '11111111-1111-4111-8111-111111111111',
      at: 1,
      trigger: 'adapted',
      dial: 'hint_start',
      tag: 'log-replication',
      source: 'adapted',
      from: null,
      to: 'worked_step',
      citedIds: ['a1', 'a2'],
    },
  ],
} as const

describe('teaching policy wire shapes', () => {
  it('round-trips a policy view and a tag merge result', () => {
    expectRoundTrip(TeachingPolicyView, VIEW)
    expectRoundTrip(TagChangeResult, {
      policy: VIEW,
      conflicts: [{ dial: 'hint_start', kept: 'worked_step', dropped: 'nudge' }],
    })
  })

  it('round-trips the generated policy reasons and failure time, rejecting unknown triggers', () => {
    const generation = {
      snapshotId: '22222222-2222-4222-8222-222222222222',
      at: 2,
      trigger: 'reuse',
      model: 'claude-sonnet-5-5',
      analysis: 'Two partial attempts on log replication.',
      reasons: [
        { dial: 'depth', tag: null, level: 'standard', citedIds: ['a1'], reason: 'Partial work.' },
      ],
    }
    expectRoundTrip(TeachingPolicyView, { ...VIEW, generation, generationFailedAt: 3 })
    expectRejected(TeachingPolicyView, {
      ...VIEW,
      generation: { ...generation, trigger: 'created' },
    })
    expectRejected(TeachingPolicyView, {
      ...VIEW,
      generation: { ...generation, reasons: [{ ...generation.reasons[0], dial: 'tone' }] },
    })
  })

  it('rejects unknown dials, sources and extra fields', () => {
    expectRejected(TeachingPolicyView, { ...VIEW, analysis: 'secret' })
    expectRejected(TeachingPolicyView, {
      ...VIEW,
      dials: [{ ...VIEW.dials[0], source: 'model' }],
    })
    expectRejected(PolicyOverrideBody, { dial: 'tone', level: 'warm' })
    expectRejected(PolicyOverrideBody, { dial: 'depth', level: ' ' })
  })
})
