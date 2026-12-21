import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vite-plus/test'

import { refreshAgentAuth } from '../src/lib/agent-auth'
import { setAgentAuthState } from '../src/lib/agent-auth/state'
import {
  authModelsResponse,
  authProvidersResponse,
  authStatusResponse,
  jsonResponse,
  OPENAI_OAUTH,
  SELECTION_OPENAI,
} from './grounded-chat-fixtures'
import { renderApp } from './render-app'

const PROJECT_ID = '770e8400-e29b-41d4-a716-446655440071'
const CHAT_ID = '550e8400-e29b-41d4-a716-446655440071'
const CREATED_AT = 1_700_000_000_000

const GRAPH = {
  milestones: [
    { id: 'a', outcome: 'Write loops', conceptTags: ['loops'], sources: [], requires: [] },
    {
      id: 'b',
      outcome: 'Use generators',
      conceptTags: ['generators'],
      sources: [],
      requires: ['a'],
    },
    { id: 'c', outcome: 'Read a CSV', conceptTags: ['csv'], sources: [], requires: ['a'] },
    {
      id: 'd',
      outcome: 'Stream a CSV lazily',
      conceptTags: ['streams'],
      sources: [],
      requires: ['b', 'c'],
    },
  ],
  suggestedNext: 'a',
}

function milestone(id: string, status: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    status,
    shown: status === 'shown',
    movedOn: false,
    available: status !== 'after',
    demonstratedTags: [],
    missingTags: [],
    after: [],
    ...extra,
  }
}

type Progress = Record<string, unknown>

function project(progress: Progress) {
  return {
    id: PROJECT_ID,
    title: 'Python',
    goal: 'Move into data engineering',
    path: [],
    nextStep: null,
    createdAt: CREATED_AT,
    goalHistory: [],
    graph: GRAPH,
    progress,
  }
}

const PICKING: Progress = {
  milestones: [
    milestone('a', 'shown'),
    milestone('b', 'available'),
    milestone('c', 'available'),
    milestone('d', 'after', { after: ['b', 'c'] }),
  ],
  pickNext: { milestoneIds: ['b', 'c'], preselected: 'c', reason: 'Opens Stream a CSV lazily' },
}

interface Call {
  method: string
  path: string
  body: unknown
}

function install(progress: Progress, overrides: Record<string, () => Response> = {}) {
  const calls: Call[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input, 'http://127.0.0.1:8788')
      const method = (init?.method ?? 'GET').toUpperCase()
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined
      calls.push({ method, path: url.pathname, body })
      const override = overrides[`${method} ${url.pathname}`]
      if (override) return override()
      if (url.pathname === '/auth/status')
        return authStatusResponse([OPENAI_OAUTH], SELECTION_OPENAI)
      if (url.pathname === '/auth/providers') return authProvidersResponse()
      if (url.pathname === '/auth/models') return authModelsResponse()
      if (url.pathname === '/projects') return jsonResponse({ projects: [project(progress)] })
      if (url.pathname === '/chats') return jsonResponse({ chats: [] })
      if (method === 'PUT' && url.pathname === `/projects/${PROJECT_ID}/direction`) {
        return jsonResponse(project(progress))
      }
      if (method === 'POST' && url.pathname === `/projects/${PROJECT_ID}/direction/plan`) {
        return jsonResponse({ id: CHAT_ID, title: 'Setting a direction', createdAt: CREATED_AT })
      }
      return jsonResponse({ error: `unhandled ${method} ${url.pathname}` }, 500)
    }),
  )
  return calls
}

async function openProject(): Promise<HTMLElement> {
  await refreshAgentAuth()
  renderApp(`/p/${PROJECT_ID}`)
  return screen.findByRole('region', { name: 'Direction' })
}

function mapOf(direction: HTMLElement): HTMLElement {
  return within(direction).getByLabelText('Milestone map')
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
})

it('offers Pick what’s next with the preselected milestone and its reason', async () => {
  const calls = install(PICKING)
  const direction = await openProject()

  const picker = await within(direction).findByRole('radiogroup', { name: "Pick what's next" })
  expect(
    within(picker).getByRole('radio', { name: 'Read a CSV' }).getAttribute('aria-checked'),
  ).toBe('true')
  expect(within(direction).getByText('Opens Stream a CSV lazily')).toBeTruthy()

  fireEvent.click(within(picker).getByRole('radio', { name: 'Use generators' }))
  fireEvent.click(within(direction).getByRole('button', { name: 'Make this next' }))

  await waitFor(() =>
    expect(
      calls.find((call) => call.method === 'PUT' && call.path.endsWith('/direction'))?.body,
    ).toMatchObject({ suggestedNext: 'b' }),
  )
})

const ENDED: Progress = {
  milestones: [
    milestone('a', 'shown'),
    milestone('b', 'shown'),
    milestone('c', 'moved-on-not-shown', { movedOn: true, missingTags: ['csv'] }),
    milestone('d', 'shown'),
  ],
  endOfPath: { notShown: ['c'] },
}

const PLAN_PATH = `/projects/${PROJECT_ID}/direction/plan`

it('starts a re-plan from the end of the path', async () => {
  const calls = install(ENDED)
  const direction = await openProject()

  expect(within(direction).getByText('Every milestone is Shown or Moved on.')).toBeTruthy()
  fireEvent.click(within(direction).getByRole('button', { name: 'Set a new direction' }))

  await waitFor(() =>
    expect(calls.some((call) => call.method === 'POST' && call.path === PLAN_PATH)).toBe(true),
  )
})

it('keeps Set a new direction in the project menu once a direction is set, and shows why it failed', async () => {
  const calls = install(PICKING, {
    [`POST ${PLAN_PATH}`]: () => jsonResponse({ error: 'planning is unavailable' }, 503),
  })
  await openProject()

  fireEvent.click(screen.getByRole('button', { name: 'Project actions' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Set a new direction' }))

  await waitFor(() =>
    expect(calls.some((call) => call.method === 'POST' && call.path === PLAN_PATH)).toBe(true),
  )
  expect(await screen.findByText(/planning is unavailable/u)).toBeTruthy()
})

it("shows why I've moved on didn't save", async () => {
  install(PICKING, {
    [`POST /projects/${PROJECT_ID}/path-marks/mark`]: () =>
      jsonResponse({ error: 'no milestone b on this direction' }, 404),
  })
  const direction = await openProject()

  fireEvent.click(within(mapOf(direction)).getByRole('button', { name: /^Use generators/u }))
  fireEvent.click(within(direction).getByRole('button', { name: "I've moved on" }))

  expect(await within(direction).findByText(/no milestone b on this direction/u)).toBeTruthy()
})

it('offers Try one problem on a milestone I moved on from without showing it', async () => {
  install(ENDED)
  const direction = await openProject()

  fireEvent.click(within(mapOf(direction)).getByRole('button', { name: /^Read a CSV/u }))

  expect(within(direction).getByText(/Not yet Demonstrated: csv/u)).toBeTruthy()
  expect(within(direction).getByRole('button', { name: 'Try one problem' })).toBeTruthy()
})

it('marks a revision on its compact Map, and a tapped node shows its outcome and sources', async () => {
  const revised = {
    milestones: [
      GRAPH.milestones[0],
      GRAPH.milestones[1],
      { ...GRAPH.milestones[3], requires: ['b'] },
      {
        id: 'e',
        outcome: 'Write a Parquet file',
        conceptTags: ['parquet'],
        sources: [
          { url: 'https://arrow.apache.org/docs/python/parquet.html', title: 'Arrow: Parquet' },
        ],
        requires: ['d'],
      },
    ],
    suggestedNext: 'a',
  }
  const progress = { ...PICKING }
  install(progress, {
    'GET /projects': () =>
      jsonResponse({
        projects: [
          {
            ...project(progress),
            pathProposal: {
              id: 'rev-1',
              graph: revised,
              changes: [
                { kind: 'added', milestoneId: 'e', outcome: 'Write a Parquet file' },
                { kind: 'dropped', milestoneId: 'c', outcome: 'Read a CSV' },
              ],
              reason: 'Parquet replaces the CSV step.',
              proposedAt: CREATED_AT,
            },
          },
        ],
      }),
  })
  const direction = await openProject()
  const map = within(direction).getByLabelText('Suggested milestones')

  const added = within(map).getByRole('button', { name: /^Write a Parquet file/u })
  expect(within(added).getByText('New')).toBeTruthy()
  expect(
    within(within(map).getByRole('button', { name: /^Read a CSV/u })).getByText('Dropped'),
  ).toBeTruthy()

  fireEvent.click(added)
  expect(within(direction).getByRole('link', { name: 'Arrow: Parquet' })).toBeTruthy()
})
