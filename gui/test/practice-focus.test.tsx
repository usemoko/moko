import type { PracticeAction, PracticeProblem } from '@moko/agent-contract'
import { SidebarProvider } from '@moko/ui/components/sidebar'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { PracticeFocus as BarePracticeFocus } from '../src/components/practice-focus'
import type { PracticeFocusProps } from '../src/components/practice-focus'
import { ShellSlotsProvider } from '../src/components/shell-slots'
import { refreshAgentAuth } from '../src/lib/agent-auth'
import { setAgentAuthState } from '../src/lib/agent-auth/state'
import { chooseRowAction, findMessageBox, findSidebar, renderApp } from './render-app'

afterEach(() => {
  cleanup()
})

function stubMatchMedia(): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
      onchange: null,
    }),
  })
}

beforeEach(() => {
  if (typeof window.matchMedia !== 'function') {
    stubMatchMedia()
  }
})

function PracticeFocus(props: PracticeFocusProps) {
  const [header, setHeader] = useState<HTMLElement | undefined>(undefined)
  return (
    <SidebarProvider>
      <ShellSlotsProvider elements={{ header }}>
        <div ref={(node) => setHeader(node ?? undefined)} />
        <BarePracticeFocus {...props} />
      </ShellSlotsProvider>
    </SidebarProvider>
  )
}

async function chooseMenuItem(trigger: string, item: string): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: trigger }))
  fireEvent.click(await screen.findByRole('menuitem', { name: new RegExp(item) }))
}

const PROBLEM_ID = '660e8400-e29b-41d4-a716-446655440010'
const CHAT_ID = '550e8400-e29b-41d4-a716-446655440000'
const CREATED_AT = 1_700_000_000_000

const ACCOUNT = {
  provider: 'anthropic',
  type: 'oauth' as const,
  key: 'acct-1',
  email: 'learner@example.com',
}

const SELECTION = {
  provider: 'anthropic',
  account: 'acct-1',
  model: 'claude-sonnet-4-5',
}

function activeProblem(overrides: Partial<PracticeProblem> = {}): PracticeProblem {
  return {
    id: PROBLEM_ID,
    chatId: CHAT_ID,
    status: 'active',
    statement: 'Name two causes of stale reads across replicas.',
    draft: '',
    ...overrides,
  }
}

describe('PracticeFocus empty start', () => {
  it('offers start and back when no problem is open', () => {
    const onStart = vi.fn()
    const onBack = vi.fn()
    render(
      <PracticeFocus
        problem={null}
        busy={false}
        onStart={onStart}
        onAction={vi.fn()}
        onBack={onBack}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Start a problem' }))
    expect(onStart).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Exit' }))
    expect(onBack).toHaveBeenCalledTimes(1)
  })
})

describe('PracticeFocus active controls', () => {
  it('rejects empty submit without calling onAction and focuses the field', async () => {
    const onAction = vi.fn()
    render(
      <PracticeFocus
        problem={activeProblem()}
        busy={false}
        onStart={vi.fn()}
        onAction={onAction}
        onBack={vi.fn()}
      />,
    )

    expect(screen.getByText('Name two causes of stale reads across replicas.')).toBeTruthy()
    expect(screen.queryByLabelText('Solution')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Submit response' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/Write your reasoning/)
    expect(onAction).not.toHaveBeenCalled()

    const box = screen.getByRole('textbox', { name: 'Your response and reasoning' })
    expect(document.activeElement).toBe(box)
  })

  it('submits trimmed response and can leave with draft', async () => {
    const onAction = vi.fn(async () => undefined)
    render(
      <PracticeFocus
        problem={activeProblem({ draft: 'partial notes' })}
        busy={false}
        onStart={vi.fn()}
        onAction={onAction}
        onBack={vi.fn()}
      />,
    )

    const box = screen.getByRole('textbox', { name: 'Your response and reasoning' })
    expect((box as HTMLTextAreaElement).value).toBe('partial notes')

    fireEvent.change(box, { target: { value: '  Quorum lag and async replication.  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit response' }))

    await waitFor(() => {
      expect(onAction).toHaveBeenCalledWith(PROBLEM_ID, {
        action: 'submit',
        response: 'Quorum lag and async replication.',
      } satisfies PracticeAction)
    })

    onAction.mockClear()
    fireEvent.change(box, { target: { value: 'keep me' } })
    fireEvent.click(screen.getByRole('button', { name: 'Exit' }))

    await waitFor(() => {
      expect(onAction).toHaveBeenCalledWith(PROBLEM_ID, {
        action: 'leave',
        draft: 'keep me',
      } satisfies PracticeAction)
    })
  })

  it('reveals via onAction', async () => {
    const onAction = vi.fn(async () => undefined)
    render(
      <PracticeFocus
        problem={activeProblem()}
        busy={false}
        onStart={vi.fn()}
        onAction={onAction}
        onBack={vi.fn()}
      />,
    )

    await chooseMenuItem('More practice actions', 'Reveal solution')
    expect(onAction).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByRole('button', { name: 'Reveal' }))
    await waitFor(() => {
      expect(onAction).toHaveBeenCalledWith(PROBLEM_ID, { action: 'reveal' })
    })
  })

  it('saves draft via Get help without submitting', async () => {
    const onAction = vi.fn(async () => undefined)
    render(
      <PracticeFocus
        problem={activeProblem()}
        busy={false}
        onStart={vi.fn()}
        onAction={onAction}
        onBack={vi.fn()}
      />,
    )

    const box = screen.getByRole('textbox', { name: 'Your response and reasoning' })
    fireEvent.change(box, { target: { value: 'need a clarifying question' } })
    await chooseMenuItem('Get help', 'Give me a hint')

    await waitFor(() => {
      expect(onAction).toHaveBeenCalledWith(PROBLEM_ID, {
        action: 'save-draft',
        draft: 'need a clarifying question',
      } satisfies PracticeAction)
    })
  })

  it('lists accepted help events and skips without solution', async () => {
    const onAction = vi.fn(async () => undefined)
    const { rerender } = render(
      <PracticeFocus
        problem={activeProblem({
          help: [
            {
              kind: 'clarification',
              text: 'Assume single-region quorum.',
              createdAt: CREATED_AT,
            },
            { kind: 'hint', text: 'Think about lag windows.', createdAt: CREATED_AT + 1 },
          ],
        } as PracticeProblem)}
        busy={false}
        onStart={vi.fn()}
        onAction={onAction}
        onBack={vi.fn()}
      />,
    )

    const help = screen.getByRole('region', { name: 'Help so far' })
    expect(within(help).getByText('Assume single-region quorum.')).toBeTruthy()
    expect(within(help).getByText('Think about lag windows.')).toBeTruthy()

    await chooseMenuItem('More practice actions', 'Skip this problem')
    await waitFor(() => {
      expect(onAction).toHaveBeenCalledWith(PROBLEM_ID, { action: 'skip' })
    })

    rerender(
      <PracticeFocus
        problem={activeProblem({ status: 'skipped' } as PracticeProblem)}
        busy={false}
        onStart={vi.fn()}
        onAction={vi.fn()}
        onBack={vi.fn()}
      />,
    )
    expect(screen.queryByLabelText('Solution')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Try a fresh problem' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Start a problem' })).toBeTruthy()
  })

  it('keeps draft text when leave fails', async () => {
    const onAction = vi.fn(async () => {
      throw new Error('sidecar unavailable')
    })
    render(
      <PracticeFocus
        problem={activeProblem()}
        busy={false}
        onStart={vi.fn()}
        onAction={onAction}
        onBack={vi.fn()}
      />,
    )

    const box = screen.getByRole('textbox', { name: 'Your response and reasoning' })
    fireEvent.change(box, { target: { value: 'must survive failure' } })
    fireEvent.click(screen.getByRole('button', { name: 'Exit' }))

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/sidecar unavailable/)
    })
    expect((box as HTMLTextAreaElement).value).toBe('must survive failure')
  })
})

describe('PracticeFocus left / revealed / submitted', () => {
  it('left state offers resume without statement or solution', async () => {
    const onAction = vi.fn(async () => undefined)
    render(
      <PracticeFocus
        problem={activeProblem({ status: 'left', draft: 'saved draft', statement: 'SECRET' })}
        busy={false}
        onStart={vi.fn()}
        onAction={onAction}
        onBack={vi.fn()}
      />,
    )

    expect(screen.queryByText('SECRET')).toBeNull()
    expect(screen.queryByLabelText('Solution')).toBeNull()
    expect(screen.queryByRole('textbox')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Resume' }))
    await waitFor(() => {
      expect(onAction).toHaveBeenCalledWith(PROBLEM_ID, { action: 'resume' })
    })
  })

  it('revealed locks submit, shows solution, and offers fresh problem', () => {
    const onStart = vi.fn()
    const onBack = vi.fn()
    render(
      <PracticeFocus
        problem={activeProblem({
          status: 'revealed',
          solution: 'Replica lag under eventual consistency.',
        })}
        busy={false}
        onStart={onStart}
        onAction={vi.fn()}
        onBack={onBack}
      />,
    )

    const solution = screen.getByRole('region', { name: 'Solution' })
    expect(within(solution).getByText('Replica lag under eventual consistency.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Submit response' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Try a fresh problem' }))
    expect(onStart).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Back to chat' }))
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('submitted without feedback hides the solution until asked', () => {
    const onAction = vi.fn()
    render(
      <PracticeFocus
        problem={activeProblem({
          status: 'submitted',
          attempt: { id: 'att-1', response: 'My answer', classification: 'independent' },
        })}
        busy={false}
        onStart={vi.fn()}
        onAction={onAction}
        onBack={vi.fn()}
      />,
    )
    expect(screen.queryByRole('region', { name: 'Solution' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show solution now' }))
    expect(onAction).toHaveBeenCalledWith(PROBLEM_ID, { action: 'reveal' })
  })

  it('submitted shows solution, independent label, and return to chat', () => {
    const onBack = vi.fn()
    render(
      <PracticeFocus
        problem={activeProblem({
          status: 'submitted',
          solution: 'Prepared solution text.',
          attempt: {
            id: 'att-1',
            response: 'My answer',
            classification: 'independent',
            feedback: {
              text: 'Solid quorum reasoning.',
              provider: 'anthropic',
              account: 'acct-1',
              model: 'claude-sonnet-4-5',
            },
          },
        })}
        busy={false}
        onStart={vi.fn()}
        onAction={vi.fn()}
        onBack={onBack}
      />,
    )

    expect(screen.getByText('Independent attempt')).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Solution' })).toBeTruthy()
    expect(screen.queryByText('Solid quorum reasoning.')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Submit response' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Back to chat' }))
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('shows Assisted attempt classification', () => {
    render(
      <PracticeFocus
        problem={activeProblem({
          status: 'submitted',
          solution: 'Prepared solution text.',
          attempt: {
            id: 'att-2',
            response: 'With the lag hint',
            classification: 'assisted',
          },
        } as PracticeProblem)}
        busy={false}
        onStart={vi.fn()}
        onAction={vi.fn()}
        onBack={vi.fn()}
      />,
    )

    expect(screen.getByText('Assisted attempt')).toBeTruthy()
  })

  it('busy disables primary controls', () => {
    render(
      <PracticeFocus
        problem={activeProblem({ draft: 'x' })}
        busy={true}
        onStart={vi.fn()}
        onAction={vi.fn()}
        onBack={vi.fn()}
      />,
    )

    expect(screen.getByRole('button', { name: 'Submit response' })).toHaveProperty('disabled', true)
    expect(screen.getByRole('button', { name: 'More practice actions' })).toHaveProperty(
      'disabled',
      true,
    )
  })
})

describe('Chat practice Focus reachability', () => {
  function jsonResponse(data: unknown, status = 200): Response {
    return new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  function pathOf(input: RequestInfo | URL): string {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    return new URL(raw, 'http://127.0.0.1:8788').pathname
  }

  function methodOf(input: RequestInfo | URL, init?: RequestInit): string {
    if (init?.method) {
      return init.method.toUpperCase()
    }
    if (typeof input === 'object' && input !== null && 'method' in input && input.method) {
      return String(input.method).toUpperCase()
    }
    return 'GET'
  }

  function bodyOf(input: RequestInfo | URL, init?: RequestInit): unknown {
    const rawBody =
      init?.body ??
      (typeof input === 'object' && input !== null && 'body' in input ? input.body : undefined)
    if (rawBody == null || rawBody === '') {
      return undefined
    }
    const text =
      typeof rawBody === 'string'
        ? rawBody
        : rawBody instanceof ArrayBuffer
          ? new TextDecoder().decode(rawBody)
          : String(rawBody)
    return JSON.parse(text) as unknown
  }

  beforeEach(() => {
    setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
  })

  it('keeps the Focus draft through Leave and Resume', async () => {
    let problem: PracticeProblem | null = activeProblem({
      draft: 'edge notes',
      statement: 'Name two causes of stale reads across replicas.',
    })
    const practicePosts: unknown[] = []

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = pathOf(input)
      const method = methodOf(input, init)
      const parsed = bodyOf(input, init)

      if (path === '/auth/status' && method === 'GET') {
        return jsonResponse({ accounts: [ACCOUNT], reLogin: [], selection: SELECTION })
      }
      if (path === '/auth/providers' && method === 'GET') {
        return jsonResponse({
          providers: [{ id: 'anthropic', name: 'Claude', authTypes: ['oauth', 'api_key'] }],
        })
      }
      if (path === '/auth/models' && method === 'GET') {
        return jsonResponse({
          providers: [
            {
              provider: 'anthropic',
              models: [{ id: 'claude-sonnet-4-5', name: 'Claude Sonnet 4.5' }],
            },
          ],
        })
      }
      if (path === '/projects' && method === 'GET') {
        return jsonResponse({ projects: [] })
      }
      if (path === '/chats' && method === 'GET') {
        return jsonResponse({
          chats: [
            { id: CHAT_ID, title: 'Replicas', createdAt: CREATED_AT },
            {
              id: '550e8400-e29b-41d4-a716-446655440001',
              title: 'Other chat',
              createdAt: CREATED_AT - 1,
            },
          ],
        })
      }
      if (path === `/chats/${CHAT_ID}` && method === 'GET') {
        return jsonResponse({
          chat: { id: CHAT_ID, title: 'Replicas', createdAt: CREATED_AT },
          messages: [{ role: 'user', text: 'hi', createdAt: CREATED_AT }],
        })
      }
      if (path === `/chats/${CHAT_ID}/practice` && method === 'GET') {
        return jsonResponse({ problem })
      }
      const actionMatch = /^\/chats\/([^/]+)\/practice\/([^/]+)$/.exec(path)
      if (actionMatch && method === 'POST') {
        practicePosts.push(parsed)
        const action = parsed as PracticeAction
        if (action.action === 'leave') {
          problem = {
            ...problem!,
            status: 'left',
            draft: action.draft,
          }
          const { solution: _drop, ...rest } = problem
          problem = rest
          return jsonResponse(problem)
        }
        if (action.action === 'resume' && problem) {
          problem = { ...problem, status: 'active' }
          return jsonResponse(problem)
        }
        return jsonResponse(problem)
      }

      return jsonResponse({ error: `unhandled ${method} ${path}` }, 500)
    })
    vi.stubGlobal('fetch', fetchMock)
    await refreshAgentAuth()

    renderApp()

    const sidebar = await findSidebar()
    fireEvent.click(await within(sidebar).findByRole('button', { name: 'Replicas' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Practice' })).toBeTruthy()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Practice' }))

    const focus = await screen.findByTestId('practice-focus')
    expect(within(focus).getByText('Name two causes of stale reads across replicas.')).toBeTruthy()
    const box = within(focus).getByRole('textbox', { name: 'Your response and reasoning' })
    expect((box as HTMLTextAreaElement).value).toBe('edge notes')

    fireEvent.change(box, { target: { value: 'saved for later' } })
    fireEvent.click(screen.getByRole('button', { name: 'Exit' }))

    await waitFor(() => {
      expect(practicePosts).toContainEqual({ action: 'leave', draft: 'saved for later' })
    })

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resume practice' })).toBeTruthy()
    })
    await waitFor(() => expect(screen.queryByTestId('practice-focus')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Resume practice' }))

    const paused = await screen.findByTestId('practice-focus')
    const resume = await within(paused).findByRole('button', { name: 'Resume' })
    expect(within(paused).queryByText('Name two causes of stale reads across replicas.')).toBeNull()
    fireEvent.click(resume)
    const resumedBox = await within(paused).findByRole<HTMLTextAreaElement>('textbox', {
      name: 'Your response and reasoning',
    })
    expect(resumedBox.value).toBe('saved for later')
  })

  it('Get help saves draft then returns to chat without sending a turn', async () => {
    let problem: PracticeProblem | null = activeProblem({
      draft: '',
      statement: 'Name two causes of stale reads across replicas.',
    })
    const practicePosts: unknown[] = []
    let chatPosts = 0

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = pathOf(input)
      const method = methodOf(input, init)
      const parsed = bodyOf(input, init)

      if (path === '/auth/status' && method === 'GET') {
        return jsonResponse({ accounts: [ACCOUNT], reLogin: [], selection: SELECTION })
      }
      if (path === '/auth/providers' && method === 'GET') {
        return jsonResponse({
          providers: [{ id: 'anthropic', name: 'Claude', authTypes: ['oauth', 'api_key'] }],
        })
      }
      if (path === '/auth/models' && method === 'GET') {
        return jsonResponse({
          providers: [
            {
              provider: 'anthropic',
              models: [{ id: 'claude-sonnet-4-5', name: 'Claude Sonnet 4.5' }],
            },
          ],
        })
      }
      if (path === '/projects' && method === 'GET') {
        return jsonResponse({ projects: [] })
      }
      if (path === '/chats' && method === 'GET') {
        return jsonResponse({
          chats: [{ id: CHAT_ID, title: 'Replicas', createdAt: CREATED_AT }],
        })
      }
      if (path === `/chats/${CHAT_ID}` && method === 'GET') {
        return jsonResponse({
          chat: { id: CHAT_ID, title: 'Replicas', createdAt: CREATED_AT },
          messages: [{ role: 'user', text: 'hi', createdAt: CREATED_AT }],
        })
      }
      if (path === `/chats/${CHAT_ID}/practice` && method === 'GET') {
        return jsonResponse({ problem })
      }
      if (path === '/chat' && method === 'POST') {
        chatPosts += 1
        return jsonResponse({ error: 'unexpected chat turn' }, 500)
      }
      const actionMatch = /^\/chats\/([^/]+)\/practice\/([^/]+)$/.exec(path)
      if (actionMatch && method === 'POST') {
        practicePosts.push(parsed)
        const action = parsed as PracticeAction
        if (action.action === 'save-draft' && problem) {
          problem = { ...problem, draft: action.draft, status: 'active' }
          return jsonResponse(problem)
        }
        return jsonResponse(problem)
      }

      return jsonResponse({ error: `unhandled ${method} ${path}` }, 500)
    })
    vi.stubGlobal('fetch', fetchMock)
    await refreshAgentAuth()

    renderApp()

    const sidebar = await findSidebar()
    fireEvent.click(await within(sidebar).findByRole('button', { name: 'Replicas' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Practice' })).toBeTruthy()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Practice' }))

    const focus = await screen.findByTestId('practice-focus')
    const box = within(focus).getByRole('textbox', { name: 'Your response and reasoning' })
    fireEvent.change(box, { target: { value: 'draft before help' } })
    fireEvent.click(within(focus).getByRole('button', { name: 'Get help' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: /Give me a hint/ }))

    await waitFor(() => {
      expect(practicePosts).toContainEqual({ action: 'save-draft', draft: 'draft before help' })
    })

    await waitFor(() => {
      expect(screen.queryByTestId('practice-focus')).toBeNull()
    })
    expect(chatPosts).toBe(0)
    expect(screen.getByRole('button', { name: 'Practice' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Practice' }))
    const returned = await screen.findByTestId('practice-focus')
    const returnedBox = within(returned).getByRole<HTMLTextAreaElement>('textbox', {
      name: 'Your response and reasoning',
    })
    expect(returnedBox.value).toBe('draft before help')
  })

  it('returning to the same chat from Sources reopens the composer', async () => {
    const PROJECT_ID = '880e8400-e29b-41d4-a716-446655440088'
    const projectChatId = '550e8400-e29b-41d4-a716-446655440002'
    let chatGets = 0

    const project = {
      id: PROJECT_ID,
      title: 'Trees',
      goal: 'Learn trees',
      path: ['Start'],
      nextStep: 'Start',
      createdAt: CREATED_AT,
      goalHistory: [],
    }

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = pathOf(input)
      const method = methodOf(input, init)

      if (path === '/auth/status' && method === 'GET') {
        return jsonResponse({ accounts: [ACCOUNT], reLogin: [], selection: SELECTION })
      }
      if (path === '/auth/providers' && method === 'GET') {
        return jsonResponse({
          providers: [{ id: 'anthropic', name: 'Claude', authTypes: ['oauth', 'api_key'] }],
        })
      }
      if (path === '/auth/models' && method === 'GET') {
        return jsonResponse({
          providers: [
            {
              provider: 'anthropic',
              models: [{ id: 'claude-sonnet-4-5', name: 'Claude Sonnet 4.5' }],
            },
          ],
        })
      }
      if (path === '/projects' && method === 'GET') {
        return jsonResponse({ projects: [project] })
      }
      if (path === '/chats' && method === 'GET') {
        return jsonResponse({
          chats: [
            {
              id: projectChatId,
              title: 'Project chat',
              createdAt: CREATED_AT,
              projectId: PROJECT_ID,
            },
          ],
        })
      }
      if (path === `/chats/${projectChatId}` && method === 'GET') {
        chatGets += 1
        return jsonResponse({
          chat: {
            id: projectChatId,
            title: 'Project chat',
            createdAt: CREATED_AT,
            projectId: PROJECT_ID,
          },
          messages: [{ role: 'user', text: 'What is a tree?', createdAt: CREATED_AT }],
        })
      }
      if (path === `/projects/${PROJECT_ID}/sources` && method === 'GET') {
        return jsonResponse({ sources: [] })
      }

      return jsonResponse({ error: `unhandled ${method} ${path}` }, 500)
    })
    vi.stubGlobal('fetch', fetchMock)
    await refreshAgentAuth()

    renderApp()

    const sidebar = await findSidebar()
    fireEvent.click(await within(sidebar).findByRole('button', { name: 'Project chat' }))

    await findMessageBox()
    expect(chatGets).toBe(1)

    await chooseRowAction(sidebar, 'Trees', 'Sources')

    await waitFor(() => {
      expect(screen.getByTestId('project-sources')).toBeTruthy()
    })
    expect(screen.queryByRole('textbox', { name: 'Message' })).toBeNull()

    fireEvent.click(await within(sidebar).findByRole('button', { name: 'Project chat' }))

    await findMessageBox()
  })
})
