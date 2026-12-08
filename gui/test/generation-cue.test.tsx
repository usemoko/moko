import type { TeachingPolicyView as PolicyView } from '@moko/agent-contract/teaching-policy'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

const navigation = vi.hoisted(() => ({ path: vi.fn() }))

vi.mock('../src/lib/navigation', () => ({
  useAppNavigation: () => ({ path: navigation.path }),
}))

import { ConversationView } from '../src/components/conversation-view'
import { TeachingPolicyView } from '../src/components/policy/teaching-policy-view'

const SNAPSHOT = '11111111-1111-4111-8111-111111111111'

function assistant(text: string, generated: boolean) {
  return {
    role: 'assistant' as const,
    text,
    createdAt: 2,
    provider: 'anthropic',
    account: 'account',
    model: 'model',
    ...(generated ? { generatedPolicy: { snapshotId: SNAPSHOT } } : {}),
  }
}

function dial(name: PolicyView['dials'][number]['dial'], levels: string[], level: string) {
  return {
    dial: name,
    levels,
    learnerOnlyLevels: [],
    defaultLevel: levels.at(-1)!,
    level,
    source: level === levels.at(-1) ? ('default' as const) : ('generated' as const),
    citedIds: level === levels.at(-1) ? [] : ['e1'],
    locked: false,
    override: null,
    tags: [],
  }
}

function policyView(generation: PolicyView['generation']): PolicyView {
  return {
    scope: { kind: 'project', id: 'p1' },
    snapshotId: SNAPSHOT,
    schemaVersion: 'policy-v1',
    tags: [],
    dials: [dial('depth', ['stepwise', 'standard', 'brief'], 'standard')],
    changes: [],
    ...(generation !== undefined ? { generation } : {}),
  }
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('generated policy cue (#141)', () => {
  it('shows the cue once on the marked reply and opens the policy view', () => {
    const onOpenPolicy = vi.fn()
    render(
      <ConversationView
        messages={[assistant('First reply.', true), assistant('Second reply.', false)]}
        streamText={undefined}
        streaming={false}
        accounts={[]}
        onOpenPolicy={onOpenPolicy}
      />,
    )

    const cues = screen.getAllByRole('status', { name: 'Teaching policy set' })
    expect(cues).toHaveLength(1)
    expect(cues[0]!.textContent).toContain('Moko set where teaching starts here')
    fireEvent.click(screen.getByRole('button', { name: 'See why' }))
    expect(onOpenPolicy).toHaveBeenCalledTimes(1)
  })

  it('shows the reasons for a generated policy in the policy view', () => {
    render(
      <TeachingPolicyView
        view={policyView({
          snapshotId: SNAPSHOT,
          at: 1_700_000_000_000,
          trigger: 'reuse',
          model: 'claude-sonnet-5-5',
          analysis: 'Two earlier attempts on log replication ended partial.',
          reasons: [
            {
              dial: 'depth',
              tag: null,
              level: 'standard',
              citedIds: ['e1'],
              reason: 'Earlier log replication attempts were partial.',
            },
          ],
        })}
        conflicts={[]}
        busy={false}
        error={undefined}
        onSetOverride={vi.fn()}
        onRemoveOverride={vi.fn()}
        onRenameTag={vi.fn()}
        onMergeTags={vi.fn()}
      />,
    )

    const reasons = screen.getByRole('region', { name: 'Why teaching starts here' })
    expect(reasons.textContent).toContain('Set when this Project started because')
    expect(reasons.textContent).toContain('Two earlier attempts on log replication ended partial.')
    expect(reasons.textContent).toContain(
      'Explanation depth: Standard · Earlier log replication attempts were partial.',
    )
  })

  it('omits the reasons when no generated policy applies', () => {
    render(
      <TeachingPolicyView
        view={policyView(undefined)}
        conflicts={[]}
        busy={false}
        error={undefined}
        onSetOverride={vi.fn()}
        onRemoveOverride={vi.fn()}
        onRenameTag={vi.fn()}
        onMergeTags={vi.fn()}
      />,
    )
    expect(screen.queryByRole('region', { name: 'Why teaching starts here' })).toBeNull()
  })
})
