import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { ProjectHeaderActions } from '../src/components/focus/project-header-actions'
import { TeachingPolicyPanel } from '../src/components/policy/teaching-policy-panel'
import { jsonResponse, renderWithPanel } from './focus-recap-helpers'

const CHAT = '550e8400-e29b-41d4-a716-446655440000'
const PROJECT = '550e8400-e29b-41d4-a716-446655440099'
const SNAPSHOT = '11111111-1111-4111-8111-111111111111'

function dial(
  name: string,
  levels: string[],
  defaultLevel: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    dial: name,
    levels,
    learnerOnlyLevels: name === 'questioning' ? ['none'] : [],
    defaultLevel,
    level: defaultLevel,
    source: 'default',
    citedIds: [],
    locked: false,
    override: null,
    tags: [],
    ...overrides,
  }
}

function view(overrides: Record<string, unknown> = {}) {
  return {
    scope: { kind: 'project', id: PROJECT },
    snapshotId: SNAPSHOT,
    schemaVersion: 'policy-v1',
    tags: ['log-repl', 'log-replication'],
    dials: [
      dial(
        'guidance',
        ['worked_example', 'completion', 'guided_problem', 'independent_problem'],
        'independent_problem',
      ),
      dial('sequence', ['explain_first', 'predict_then_explain', 'attempt_first'], 'explain_first'),
      dial('hint_start', ['worked_step', 'method', 'nudge'], 'method', {
        tags: [
          {
            tag: 'log-replication',
            level: 'worked_step',
            source: 'adapted',
            citedIds: ['a1', 'a2'],
            locked: false,
          },
        ],
      }),
      dial('questioning', ['high', 'medium', 'low', 'none'], 'low', {
        level: 'medium',
        source: 'learner',
        locked: true,
        override: 'medium',
      }),
      dial('depth', ['stepwise', 'standard', 'brief'], 'brief', {
        level: 'standard',
        source: 'generated',
        citedIds: ['e1'],
      }),
    ],
    changes: [
      {
        snapshotId: SNAPSHOT,
        at: 1_700_000_000_000,
        trigger: 'override',
        dial: 'questioning',
        tag: null,
        source: 'learner',
        from: null,
        to: 'medium',
        citedIds: [],
      },
      {
        snapshotId: '22222222-2222-4222-8222-222222222222',
        at: 1_699_000_000_000,
        trigger: 'adapted',
        dial: 'hint_start',
        tag: 'log-replication',
        source: 'adapted',
        from: null,
        to: 'worked_step',
        citedIds: ['a1', 'a2'],
      },
    ],
    ...overrides,
  }
}

function urlOf(input: RequestInfo | URL): URL {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  return new URL(raw, 'http://127.0.0.1:8788')
}

interface Call {
  method: string
  path: string
  search: string
  body: unknown
}

function installPolicyFetch(responses: Record<string, unknown> = {}) {
  const calls: Call[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = urlOf(input)
      const path = url.pathname
      const method = (
        init?.method ?? (input instanceof Request ? input.method : 'GET')
      ).toUpperCase()
      const raw = init?.body ?? (input instanceof Request ? await input.clone().text() : undefined)
      const body = typeof raw === 'string' && raw.length > 0 ? JSON.parse(raw) : undefined
      calls.push({ method, path, search: url.search, body })
      const key = `${method} ${path}`
      return jsonResponse(responses[key] ?? view())
    }),
  )
  return calls
}

function renderPanel() {
  return renderWithPanel(
    <TeachingPolicyPanel scope={{ kind: 'chat', chatId: CHAT }} open onClose={() => undefined} />,
  )
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Teaching policy view (#136)', () => {
  it('shows each dial with its level, source label, tag deltas and change log', async () => {
    installPolicyFetch()
    renderPanel()

    const questioning = await screen.findByRole('group', { name: 'Check questions' })
    expect(within(questioning).getByText('Medium', { selector: 'span' })).toBeTruthy()
    expect(within(questioning).getByText('Set by you')).toBeTruthy()
    const depth = screen.getByRole('group', { name: 'Explanation depth' })
    expect(within(depth).getByText('Standard', { selector: 'span' })).toBeTruthy()
    expect(within(depth).getByText('Set when this started')).toBeTruthy()
    const hint = screen.getByRole('group', { name: 'First hint' })
    expect(within(hint).getByText('Method', { selector: 'span' })).toBeTruthy()
    expect(within(hint).getByText('Default')).toBeTruthy()
    expect(within(hint).getByText(/log-replication: Worked step/u)).toBeTruthy()
    expect(within(hint).getByText('Adapted because of 2 attempts')).toBeTruthy()

    const log = screen.getByRole('list', { name: 'Change log' })
    const entries = within(log).getAllByRole('listitem')
    expect(entries.map((entry) => entry.textContent)).toEqual([
      expect.stringContaining('Check questions: Medium · Set by you'),
      expect.stringContaining(
        'First hint (log-replication): Worked step · Adapted because of 2 attempts',
      ),
    ])
  })

  it('sets and removes scope overrides through the policy routes', async () => {
    const calls = installPolicyFetch()
    renderPanel()

    const depthSelect = await screen.findByRole('combobox', { name: 'Explanation depth level' })
    fireEvent.change(depthSelect, { target: { value: 'stepwise' } })
    await waitFor(() => expect(calls.some(({ method }) => method === 'PUT')).toBe(true))
    expect(calls.find(({ method }) => method === 'PUT')).toMatchObject({
      path: `/chats/${CHAT}/policy/overrides`,
      body: { dial: 'depth', level: 'stepwise' },
    })

    fireEvent.change(screen.getByRole('combobox', { name: 'Check questions level' }), {
      target: { value: '' },
    })
    await waitFor(() => expect(calls.some(({ method }) => method === 'DELETE')).toBe(true))
    expect(calls.find(({ method }) => method === 'DELETE')).toMatchObject({
      path: `/chats/${CHAT}/policy/overrides/questioning`,
    })
  })

  it('offers learner-only levels marked as yours to choose', async () => {
    installPolicyFetch()
    renderPanel()

    const select = await screen.findByRole('combobox', { name: 'Check questions level' })
    expect(
      within(select).getByRole('option', { name: 'None (only you can choose this)' }),
    ).toBeTruthy()
  })

  it('merges tags and shows the conflicting settings it dropped', async () => {
    const calls = installPolicyFetch({
      [`POST /chats/${CHAT}/policy/tags/merge`]: {
        policy: view({ tags: ['log-replication'] }),
        conflicts: [{ dial: 'hint_start', kept: 'worked_step', dropped: 'nudge' }],
      },
    })
    renderPanel()

    fireEvent.change(await screen.findByRole('combobox', { name: 'Merge tag' }), {
      target: { value: 'log-repl' },
    })
    fireEvent.change(screen.getByRole('combobox', { name: 'Into tag' }), {
      target: { value: 'log-replication' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Merge' }))

    const alert = await screen.findByRole('status')
    expect(alert.textContent).toContain('First hint: kept Worked step, dropped Nudge')
    expect(calls.find(({ path }) => path.endsWith('/tags/merge'))).toMatchObject({
      method: 'POST',
      body: { from: 'log-repl', into: 'log-replication' },
    })
  })

  it('reads and changes a Project policy through the Project routes', async () => {
    const calls = installPolicyFetch()
    renderWithPanel(
      <TeachingPolicyPanel
        scope={{ kind: 'project', projectId: PROJECT }}
        open
        onClose={() => undefined}
      />,
    )

    const depthSelect = await screen.findByRole('combobox', { name: 'Explanation depth level' })
    expect(calls[0]).toMatchObject({ method: 'GET', path: `/projects/${PROJECT}/policy` })
    fireEvent.change(depthSelect, { target: { value: 'stepwise' } })
    await waitFor(() => expect(calls.some(({ method }) => method === 'PUT')).toBe(true))
    expect(calls.find(({ method }) => method === 'PUT')).toMatchObject({
      path: `/projects/${PROJECT}/policy/overrides`,
      body: { dial: 'depth', level: 'stepwise' },
    })
  })

  it('renames a tag', async () => {
    const calls = installPolicyFetch({
      [`POST /chats/${CHAT}/policy/tags/rename`]: { policy: view(), conflicts: [] },
    })
    renderPanel()

    fireEvent.change(await screen.findByRole('combobox', { name: 'Rename tag' }), {
      target: { value: 'log-repl' },
    })
    fireEvent.change(screen.getByRole('textbox', { name: 'New tag name' }), {
      target: { value: 'log shipping' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }))

    await waitFor(() =>
      expect(calls.find(({ path }) => path.endsWith('/tags/rename'))).toMatchObject({
        method: 'POST',
        body: { from: 'log-repl', to: 'log shipping' },
      }),
    )
  })
})

describe('Teaching policy from the Project screen', () => {
  it('offers the policy view in the Project header', () => {
    const onPolicy = vi.fn()
    render(
      <ProjectHeaderActions
        onSources={vi.fn()}
        onPolicy={onPolicy}
        onEditGoal={vi.fn()}
        onDelete={vi.fn()}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Teaching policy' }))
    expect(onPolicy).toHaveBeenCalledTimes(1)
  })
})
