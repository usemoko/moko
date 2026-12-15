import { EditorView } from '@codemirror/view'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { refreshAgentAuth } from '../src/lib/agent-auth'
import { setAgentAuthState } from '../src/lib/agent-auth/state'
import {
  authModelsResponse,
  authProvidersResponse,
  authStatusResponse,
  CREATED_AT,
  jsonResponse,
  OPENAI_OAUTH,
  SELECTION_OPENAI,
  sseFrame,
  sseResponse,
} from './grounded-chat-fixtures'
import { findMessageBox, renderApp } from './render-app'

const CHAT_ID = '550e8400-e29b-41d4-a716-446655440123'
const V1_ID = '990e8400-e29b-41d4-a716-446655440001'
const V2_ID = '990e8400-e29b-41d4-a716-446655440002'
const DRAFT_KEY = `moko.codeDraft.${CHAT_ID}`

const CODE = [
  'def two_sum(nums, target):',
  '    seen = {}',
  '    for i in range(len(nums)):',
  '        need = target - nums[i]',
  '        if need in seen.values():',
  '            return [seen[need], i]',
  '        seen[nums[i]] = i',
  '    return []',
  '',
].join('\n')

const DRAFT = { name: 'two_sum.py', language: 'python', text: CODE }

const NOTES = [
  {
    id: 'note-a',
    kind: 'mistake',
    fromLine: 5,
    toLine: 5,
    anchorText: 'if need in seen.values():',
    nudge: 'What does `in` check on a dict by default?',
    why: 'Membership on a dict checks keys, so scanning values is O(n) each time.',
  },
  {
    id: 'note-b',
    kind: 'improve',
    fromLine: 3,
    toLine: 3,
    anchorText: 'for i in range(len(nums)):',
    nudge: 'You index nums by hand here.',
  },
  {
    id: 'note-c',
    kind: 'good',
    fromLine: 2,
    toLine: 2,
    anchorText: 'seen = {}',
    nudge: 'A dict for lookups is the right tool.',
  },
]

interface Turn {
  frames?: string[]
  reply?: string
  fail?: boolean
  hang?: boolean
}

interface Sidecar {
  messages: unknown[]
  chatPosts: Record<string, unknown>[]
  versions: Record<string, Record<string, unknown>>
  turns: Turn[]
}

function pathOf(input: RequestInfo | URL): string {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  return new URL(raw, 'http://127.0.0.1:8788').pathname
}

function versionRecord(id: string, version: number, text: string, notes: unknown[]) {
  return {
    id,
    chatId: CHAT_ID,
    version,
    name: 'two_sum.py',
    language: 'python',
    text,
    createdAt: CREATED_AT,
    notes,
  }
}

function codeAttachment(id: string, version: number, text: string) {
  return { kind: 'code', name: 'two_sum.py', language: 'python', text, codeVersionId: id, version }
}

function commitTurn(sidecar: Sidecar, body: Record<string, unknown>): Response {
  sidecar.chatPosts.push(body)
  const turn = sidecar.turns.shift() ?? {}
  if (turn.hang === true)
    return new Response(new ReadableStream(), {
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
    })
  if (turn.fail === true) return sseResponse(sseFrame('error', { message: 'The model is busy.' }))
  const uploads = (body.attachments ?? []) as Record<string, unknown>[]
  const reply = turn.reply ?? 'Let me look.'
  const versionId = sidecar.chatPosts.length === 1 ? V1_ID : V2_ID
  sidecar.messages.push(
    {
      role: 'user',
      text: body.text,
      createdAt: CREATED_AT + 1,
      attachments: uploads.map((upload) => ({
        ...upload,
        codeVersionId: versionId,
        version: sidecar.chatPosts.length,
      })),
    },
    { role: 'assistant', text: reply, createdAt: CREATED_AT + 2, ...SELECTION_OPENAI },
  )
  return sseResponse(
    [...(turn.frames ?? []), sseFrame('done', { text: reply, ...SELECTION_OPENAI })].join(''),
  )
}

function route(sidecar: Sidecar, method: string, path: string, body: unknown): Response {
  if (path === '/auth/status') return authStatusResponse([OPENAI_OAUTH], SELECTION_OPENAI)
  if (path === '/auth/providers') return authProvidersResponse()
  if (path === '/auth/models') return authModelsResponse()
  if (path === '/projects') return jsonResponse({ projects: [] })
  const chat = { id: CHAT_ID, title: 'Two sum', createdAt: CREATED_AT, projectId: null }
  if (path === '/chats') return jsonResponse({ chats: [chat] })
  if (path === `/chats/${CHAT_ID}`) return jsonResponse({ chat, messages: sidecar.messages })
  if (path === `/chats/${CHAT_ID}/practice`) return jsonResponse({ problem: null })
  const version = /^\/chats\/[^/]+\/code-versions\/([^/]+)$/u.exec(path)?.[1]
  if (version !== undefined && sidecar.versions[version] !== undefined) {
    return jsonResponse(sidecar.versions[version])
  }
  if (method === 'POST' && path === '/chat') {
    return commitTurn(sidecar, body as Record<string, unknown>)
  }
  return jsonResponse({ error: `unhandled ${method} ${path}` }, 500)
}

function installSidecar(options: Partial<Sidecar> = {}): Sidecar {
  const sidecar: Sidecar = {
    messages: options.messages ?? [],
    chatPosts: [],
    versions: options.versions ?? {},
    turns: options.turns ?? [],
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const raw = init?.body
      const body = typeof raw === 'string' && raw !== '' ? JSON.parse(raw) : undefined
      return route(sidecar, (init?.method ?? 'GET').toUpperCase(), pathOf(input), body)
    }),
  )
  return sidecar
}

async function openChat(): Promise<HTMLTextAreaElement> {
  await refreshAgentAuth()
  renderApp(`/chat/${CHAT_ID}`)
  return findMessageBox()
}

function editorPanel(): HTMLElement {
  return screen.getByRole('complementary', { name: 'Code editor' })
}

function codeBox(panel: HTMLElement): HTMLElement {
  return within(panel).getByRole('textbox', { name: 'Code' })
}

function findCodeBox(panel: HTMLElement): Promise<HTMLElement> {
  return within(panel).findByRole('textbox', { name: 'Code' })
}

async function sendDraftAndGetNotes(): Promise<{ sidecar: Sidecar; panel: HTMLElement }> {
  localStorage.setItem(DRAFT_KEY, JSON.stringify(DRAFT))
  const sidecar = installSidecar({
    turns: [
      {
        frames: [sseFrame('code-notes', { codeVersionId: V1_ID, version: 1, notes: NOTES })],
        reply: 'Line 5 decides the complexity [①].',
      },
    ],
  })
  await openChat()
  fireEvent.click(screen.getByRole('button', { name: 'Open code editor' }))
  const panel = await screen.findByRole('complementary', { name: 'Code editor' })
  await findCodeBox(panel)
  fireEvent.click(within(panel).getByRole('button', { name: 'Send to chat' }))
  await within(panel).findByRole('region', { name: 'Notes on v1' })
  await screen.findByRole('button', { name: 'Open note ① on v1' })
  return { sidecar, panel }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
  setAgentAuthState({ status: 'unknown', accounts: [], reLogin: [] })
})

describe('Code notes (#178)', () => {
  it('shows the tutor’s notes with their kinds, in the tutor’s order, one open at a time', async () => {
    const { panel } = await sendDraftAndGetNotes()
    const strip = within(panel).getByRole('region', { name: 'Notes on v1' })
    const toggles = within(strip).getAllByRole('button', { name: /^Note [①②③]/u })
    expect(toggles.map((toggle) => toggle.textContent)).toEqual([
      expect.stringMatching(/①.*Line 5.*Mistake/u),
      expect.stringMatching(/②.*Line 3.*Could be better/u),
      expect.stringMatching(/③.*Line 2.*Good/u),
    ])
    expect(toggles.map((toggle) => toggle.getAttribute('aria-expanded'))).toEqual([
      'true',
      'false',
      'false',
    ])
    expect(within(strip).getByText(/What does `in` check on a dict/u)).toBeTruthy()

    fireEvent.click(toggles[1]!)
    expect(toggles.map((toggle) => toggle.getAttribute('aria-expanded'))).toEqual([
      'false',
      'true',
      'false',
    ])

    const markers = [...panel.querySelectorAll('[data-code-note-marker]')]
    expect(markers.map((marker) => marker.textContent)).toEqual(
      expect.arrayContaining(['●', '◆', '✓']),
    )
    const badges = [...panel.querySelectorAll('[data-code-note-badge]')]
    expect(badges.map((badge) => badge.textContent)).toEqual(['③', '②', '①'])
  })

  it('dismisses a note with Got it and tells the tutor on the next send', async () => {
    const { sidecar, panel } = await sendDraftAndGetNotes()
    const strip = within(panel).getByRole('region', { name: 'Notes on v1' })
    fireEvent.click(within(strip).getByRole('button', { name: 'Got it' }))

    await waitFor(() =>
      expect(within(strip).queryByRole('button', { name: /^Note ①/u })).toBeNull(),
    )
    expect(within(strip).getAllByRole('button', { name: /^Note [②③]/u })).toHaveLength(2)

    const messageBox = screen.getByRole('textbox', { name: 'Message' }) as HTMLTextAreaElement
    await waitFor(() => expect(messageBox.disabled).toBe(false))
    fireEvent.change(messageBox, { target: { value: 'Thanks, fixing it' } })
    fireEvent.keyDown(messageBox, { key: 'Enter' })

    await waitFor(() => expect(sidecar.chatPosts).toHaveLength(2))
    expect(sidecar.chatPosts[1]).toMatchObject({
      text: 'Thanks, fixing it',
      codeFeedback: { dismissedNoteIds: ['note-a'] },
    })
  })

  it('asks about a note in chat by prefilling and focusing the composer', async () => {
    const { panel } = await sendDraftAndGetNotes()
    const strip = within(panel).getByRole('region', { name: 'Notes on v1' })
    fireEvent.click(within(strip).getByRole('button', { name: /^Note ②/u }))
    fireEvent.click(await within(strip).findByRole('button', { name: 'Ask in chat' }))

    const messageBox = screen.getByRole('textbox', { name: 'Message' }) as HTMLTextAreaElement
    await waitFor(() => expect(messageBox.value).toBe('About note ② on line 3: '))
    await waitFor(() => expect(document.activeElement).toBe(messageBox))
  })

  it('dims a note whose lines the learner edits and moves the others with the edit', async () => {
    const { panel } = await sendDraftAndGetNotes()
    const view = EditorView.findFromDOM(codeBox(panel))
    if (view === null) throw new Error('editor view missing')
    const line5 = view.state.doc.line(5)
    const at = line5.text.indexOf('seen.values()')
    view.dispatch({
      changes: {
        from: line5.from + at,
        to: line5.from + at + 'seen.values()'.length,
        insert: 'seen',
      },
    })
    view.dispatch({ changes: { from: 0, insert: '# two sum\n' } })

    const strip = within(panel).getByRole('region', { name: 'Notes on v1' })
    const edited = await within(strip).findByRole('button', {
      name: 'Note ① · Line 6 · Mistake · edited since v1',
    })
    expect(edited.textContent).toContain('edited since v1')
    expect(
      within(strip).getByRole('button', { name: 'Note ② · Line 4 · Could be better' }),
    ).toBeTruthy()
    expect(within(strip).getByRole('button', { name: 'Note ③ · Line 3 · Good' })).toBeTruthy()
  })

  it('opens the panel at a note from a chip in the tutor’s reply, after a reload', async () => {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(DRAFT))
    installSidecar({
      messages: [
        {
          role: 'user',
          text: 'Is this right?',
          createdAt: CREATED_AT,
          attachments: [codeAttachment(V1_ID, 1, CODE)],
        },
        {
          role: 'assistant',
          text: 'Your loop works [②], but line 5 is the slow part [①].',
          createdAt: CREATED_AT + 1,
          ...SELECTION_OPENAI,
        },
      ],
      versions: { [V1_ID]: versionRecord(V1_ID, 1, CODE, NOTES) },
    })
    await openChat()

    const conversation = screen.getByRole('group', { name: 'Conversation' })
    fireEvent.click(within(conversation).getByRole('button', { name: 'Open note ② on v1' }))

    const panel = await screen.findByRole('complementary', { name: 'Code editor' })
    const strip = await within(panel).findByRole('region', { name: 'Notes on v1' })
    expect(
      within(strip)
        .getByRole('button', { name: /^Note ②/u })
        .getAttribute('aria-expanded'),
    ).toBe('true')
    expect(within(strip).getByText('You index nums by hand here.')).toBeTruthy()
    expect(within(panel).getByRole('button', { name: 'Send to chat' })).toBeTruthy()
  })

  it('keeps notes on an older version behind that version’s chip after a resend', async () => {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(DRAFT))
    installSidecar({
      messages: [
        {
          role: 'user',
          text: 'First go',
          createdAt: CREATED_AT,
          attachments: [codeAttachment(V1_ID, 1, CODE)],
        },
        {
          role: 'assistant',
          text: 'Line 5 is the slow part [①].',
          createdAt: CREATED_AT + 1,
          ...SELECTION_OPENAI,
        },
        {
          role: 'user',
          text: 'Second go',
          createdAt: CREATED_AT + 2,
          attachments: [codeAttachment(V2_ID, 2, CODE)],
        },
        { role: 'assistant', text: 'Looking now.', createdAt: CREATED_AT + 3, ...SELECTION_OPENAI },
      ],
      versions: {
        [V1_ID]: versionRecord(V1_ID, 1, CODE, NOTES),
        [V2_ID]: versionRecord(V2_ID, 2, CODE, []),
      },
    })
    await openChat()

    fireEvent.click(screen.getByRole('button', { name: 'Open code editor' }))
    const panel = await screen.findByRole('complementary', { name: 'Code editor' })
    expect(within(panel).queryByRole('region', { name: /^Notes on/u })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Open note ① on v1' }))
    await within(panel).findByText('v1 · Read-only')
    const strip = await within(panel).findByRole('region', { name: 'Notes on v1' })
    expect(
      within(strip)
        .getByRole('button', { name: /^Note ①/u })
        .getAttribute('aria-expanded'),
    ).toBe('true')
    expect(within(strip).queryByRole('button', { name: 'Got it' })).toBeNull()
  })
})

describe('Code notes after review fixes (#173)', () => {
  it('keeps a note dismissed after a reload', async () => {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(DRAFT))
    installSidecar({
      messages: [
        {
          role: 'user',
          text: 'Is this right?',
          createdAt: CREATED_AT,
          attachments: [codeAttachment(V1_ID, 1, CODE)],
        },
        { role: 'assistant', text: 'See [①].', createdAt: CREATED_AT + 1, ...SELECTION_OPENAI },
      ],
      versions: {
        [V1_ID]: versionRecord(V1_ID, 1, CODE, [{ ...NOTES[0], dismissed: true }, NOTES[1]]),
      },
    })
    await openChat()
    fireEvent.click(screen.getByRole('button', { name: 'Open code editor' }))
    const panel = await screen.findByRole('complementary', { name: 'Code editor' })
    const strip = await within(panel).findByRole('region', { name: 'Notes on v1' })
    expect(within(strip).queryByRole('button', { name: /^Note ①/u })).toBeNull()
    expect(within(strip).getByRole('button', { name: /^Note ②/u })).toBeTruthy()
  })

  it('sends a dismissal again when the send that carried it fails', async () => {
    const { sidecar, panel } = await sendDraftAndGetNotes()
    sidecar.turns.push({ fail: true }, {})
    const strip = within(panel).getByRole('region', { name: 'Notes on v1' })
    fireEvent.click(within(strip).getByRole('button', { name: 'Got it' }))

    const messageBox = screen.getByRole('textbox', { name: 'Message' }) as HTMLTextAreaElement
    await waitFor(() => expect(messageBox.disabled).toBe(false))
    fireEvent.change(messageBox, { target: { value: 'Thanks' } })
    fireEvent.keyDown(messageBox, { key: 'Enter' })
    await screen.findByText('The model is busy.')
    await waitFor(() => expect(messageBox.value).toBe('Thanks'))
    fireEvent.keyDown(messageBox, { key: 'Enter' })

    await waitFor(() => expect(sidecar.chatPosts).toHaveLength(3))
    expect(sidecar.chatPosts[2]).toMatchObject({ codeFeedback: { dismissedNoteIds: ['note-a'] } })
  })

  it('does not lay the latest notes over an edited copy of an older version', async () => {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(DRAFT))
    const older = CODE.replace('    seen = {}\n', '')
    installSidecar({
      messages: [
        {
          role: 'user',
          text: 'First go',
          createdAt: CREATED_AT,
          attachments: [codeAttachment(V1_ID, 1, older)],
        },
        { role: 'assistant', text: 'Hm.', createdAt: CREATED_AT + 1, ...SELECTION_OPENAI },
        {
          role: 'user',
          text: 'Second go',
          createdAt: CREATED_AT + 2,
          attachments: [codeAttachment(V2_ID, 2, CODE)],
        },
        { role: 'assistant', text: 'See [①].', createdAt: CREATED_AT + 3, ...SELECTION_OPENAI },
      ],
      versions: {
        [V1_ID]: versionRecord(V1_ID, 1, older, []),
        [V2_ID]: versionRecord(V2_ID, 2, CODE, NOTES),
      },
    })
    await openChat()
    fireEvent.click(screen.getByRole('button', { name: 'Open code editor' }))
    const panel = await screen.findByRole('complementary', { name: 'Code editor' })
    await within(panel).findByRole('region', { name: 'Notes on v2' })

    fireEvent.click(screen.getByTitle('Open two_sum.py as sent (v1)'))
    fireEvent.click(await within(panel).findByRole('button', { name: 'Edit a copy' }))
    await within(panel).findByRole('button', { name: 'Send to chat' })
    expect(within(panel).queryByRole('region', { name: /^Notes on/u })).toBeNull()
  })

  it('shows a just-sent code chip as pending until its version is saved', async () => {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(DRAFT))
    installSidecar({ turns: [{ hang: true }] })
    await openChat()
    fireEvent.click(screen.getByRole('button', { name: 'Open code editor' }))
    const panel = await screen.findByRole('complementary', { name: 'Code editor' })
    fireEvent.click(within(panel).getByRole('button', { name: 'Send to chat' }))

    const conversation = screen.getByRole('group', { name: 'Conversation' })
    const chip = await within(conversation).findByText('two_sum.py')
    const badge = chip.closest('[data-slot="badge"]')
    expect(badge?.getAttribute('aria-busy')).toBe('true')
    expect(badge?.tagName).not.toBe('BUTTON')
  })
})

describe('Tutor opens the code editor (#178)', () => {
  const OPEN = {
    language: 'javascript',
    name: 'two_sum.js',
    starter: 'function twoSum(nums, target) {\n  // your code\n}',
  }

  async function askForCode(): Promise<HTMLTextAreaElement> {
    installSidecar({
      turns: [{ frames: [sseFrame('code-editor-open', OPEN)], reply: 'Try writing it.' }],
    })
    const messageBox = await openChat()
    fireEvent.change(messageBox, { target: { value: 'Can I try it?' } })
    fireEvent.keyDown(messageBox, { key: 'Enter' })
    return messageBox
  }

  it('opens the panel with the tutor’s language, name and starter when the draft is empty', async () => {
    await askForCode()
    const panel = await screen.findByRole('complementary', { name: 'Code editor' })
    await waitFor(() => expect(codeBox(panel).textContent).toContain('function twoSum'))
    expect(within(panel).getByText('two_sum.js')).toBeTruthy()
    expect(JSON.parse(localStorage.getItem(DRAFT_KEY) ?? '{}')).toMatchObject({
      language: 'javascript',
      name: 'two_sum.js',
    })
  })

  it('never overwrites a draft and offers the starter instead', async () => {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(DRAFT))
    await askForCode()
    const panel = await screen.findByRole('complementary', { name: 'Code editor' })
    const replace = await within(panel).findByRole('button', {
      name: "Replace with tutor's starter",
    })
    expect(codeBox(panel).textContent).toContain('def two_sum(nums, target):')
    expect(JSON.parse(localStorage.getItem(DRAFT_KEY) ?? '{}')).toMatchObject(DRAFT)

    fireEvent.click(replace)
    await waitFor(() => expect(codeBox(panel).textContent).toContain('function twoSum'))
    expect(within(panel).queryByRole('button', { name: "Replace with tutor's starter" })).toBeNull()
  })
})
