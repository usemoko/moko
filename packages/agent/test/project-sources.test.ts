import { createCredentialStore } from '@moko/agent-auth'
import type { AuthCredentialStore } from '@moko/agent-auth'
import { createLearningStore } from '@moko/learning'
import type { LearningStore } from '@moko/learning'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { createAgentServer } from '../src/index'
import type { AgentApp } from '../src/index'
import { createSession } from '../src/session'
import { assistantReply, CHAT_CREDENTIAL, mockAnthropicApi, sseResponse } from './chat/helpers'
import { createTempCredentialStore, postJson } from './helpers'
import type { TempCredentialStore } from './helpers'

/**
 * HTTP seam tests for Project Sources (#94): paste/file import, open, rename,
 * replace, remove, project scoping, and chat history independence. Fetch is
 * stubbed; never hits real providers or learner disk stores.
 */

let temp = undefined as TempCredentialStore | undefined
const stores: AuthCredentialStore[] = []
const learningStores: LearningStore[] = []

afterEach(async () => {
  vi.unstubAllGlobals()
  for (const learning of learningStores.splice(0)) {
    learning.close()
  }
  await temp?.cleanup(stores.splice(0))
  temp = undefined
})

async function appWithAccount(): Promise<AgentApp> {
  temp = await createTempCredentialStore()
  const store = createCredentialStore(temp.path)
  stores.push(store)
  store.upsertAuthCredential('anthropic', CHAT_CREDENTIAL)
  const learning = createLearningStore(':memory:')
  learningStores.push(learning)
  return createAgentServer({
    session: createSession({ credentialStore: store }),
    learningStore: learning,
  })
}

async function createProject(app: AgentApp): Promise<{ id: string }> {
  const created = await postJson(app, '/projects', {
    title: 'Sources fixture',
    goal: 'Hold learner-selected passages',
    path: ['Read', 'Annotate'],
    nextStep: 'Add a source',
  })
  expect(created.status).toBe(201)
  const body = (await created.json()) as { id: string }
  expect(body.id).toBeTruthy()
  return body
}

async function listSources(app: AgentApp, projectId: string) {
  const response = await app.request(`http://127.0.0.1/projects/${projectId}/sources`)
  return { status: response.status, body: (await response.json()) as Record<string, unknown> }
}

async function getSource(app: AgentApp, projectId: string, sourceId: string) {
  const response = await app.request(`http://127.0.0.1/projects/${projectId}/sources/${sourceId}`)
  return { status: response.status, body: (await response.json()) as Record<string, unknown> }
}

describe('Project sources (#94)', () => {
  it('imports pasted text and selected files, opens detail, renames, replaces, and removes', async () => {
    const app = await appWithAccount()
    const project = await createProject(app)

    const empty = await listSources(app, project.id)
    expect(empty.status).toBe(200)
    expect(empty.body).toEqual({ sources: [] })

    const PASTED_TEXT = 'First paragraph.\n\nSecond paragraph about quorum.\n\nThird note.'
    const pasted = await postJson(app, `/projects/${project.id}/sources`, {
      kind: 'text',
      name: 'Notes',
      text: PASTED_TEXT,
    })
    expect(pasted.status).toBe(201)
    const pastedBody = (await pasted.json()) as {
      source: {
        id: string
        name: string
        kind: string
        passages: { text: string }[]
      }
    }
    expect(pastedBody.source.name).toBe('Notes')
    expect(pastedBody.source.kind).toBe('text')
    expect(pastedBody.source.passages.length).toBeGreaterThanOrEqual(2)
    // Separators stay on the preceding passage so join restores the source exactly.
    expect(pastedBody.source.passages.map((p) => p.text).join('')).toBe(PASTED_TEXT)
    expect(pastedBody.source.passages[0]?.text).toContain('First paragraph.')
    expect(pastedBody.source.passages.at(-1)?.text).toContain('Third note.')
    expect(pastedBody.source.id).toBeTruthy()

    const FILE_TEXT = '# Heading\n\nBody line from file.\n\nTrailing section.'
    const fileImport = await postJson(app, `/projects/${project.id}/sources`, {
      kind: 'file',
      name: 'notes.MD',
      text: FILE_TEXT,
    })
    expect(fileImport.status).toBe(201)
    const fileBody = (await fileImport.json()) as {
      source: { id: string; name: string; kind: string; passages: { text: string }[] }
    }
    expect(fileBody.source.name).toBe('notes.MD')
    expect(fileBody.source.kind).toBe('file')
    expect(fileBody.source.passages.length).toBeGreaterThanOrEqual(2)
    expect(fileBody.source.passages.map((p) => p.text).join('')).toBe(FILE_TEXT)

    const listed = await listSources(app, project.id)
    expect(listed.status).toBe(200)
    expect(listed.body).toEqual({
      sources: expect.arrayContaining([
        { id: pastedBody.source.id, name: 'Notes', kind: 'text' },
        { id: fileBody.source.id, name: 'notes.MD', kind: 'file' },
      ]),
    })
    for (const row of (listed.body.sources as { id: string }[]) ?? []) {
      expect(row).not.toHaveProperty('passages')
      expect(row).not.toHaveProperty('text')
    }

    const opened = await getSource(app, project.id, pastedBody.source.id)
    expect(opened.status).toBe(200)
    const openedSource =
      opened.body && typeof opened.body === 'object' && 'source' in opened.body
        ? opened.body.source
        : undefined
    expect(openedSource).toMatchObject({
      id: pastedBody.source.id,
      name: 'Notes',
      kind: 'text',
    })
    expect(
      openedSource &&
        typeof openedSource === 'object' &&
        'passages' in openedSource &&
        Array.isArray(openedSource.passages)
        ? openedSource.passages
            .map((p) =>
              p && typeof p === 'object' && 'text' in p && typeof p.text === 'string' ? p.text : '',
            )
            .join('')
        : '',
    ).toBe(PASTED_TEXT)

    const renamed = await app.request(
      `http://127.0.0.1/projects/${project.id}/sources/${pastedBody.source.id}`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Quorum notes' }),
      },
    )
    expect(renamed.status).toBe(200)
    expect(await renamed.json()).toMatchObject({
      source: {
        id: pastedBody.source.id,
        name: 'Quorum notes',
        kind: 'text',
      },
    })
    const renamedBody = (await (
      await app.request(`http://127.0.0.1/projects/${project.id}/sources/${pastedBody.source.id}`)
    ).json()) as { source: { passages: { text: string }[] } }
    expect(renamedBody.source.passages.map((p) => p.text).join('')).toBe(PASTED_TEXT)
    const replaced = await app.request(
      `http://127.0.0.1/projects/${project.id}/sources/${fileBody.source.id}`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'file',
          name: 'replacement.txt',
          text: 'Only the replacement body remains.',
        }),
      },
    )
    expect(replaced.status).toBe(200)
    expect(await replaced.json()).toMatchObject({
      source: {
        id: fileBody.source.id,
        name: 'replacement.txt',
        kind: 'file',
        passages: [{ text: 'Only the replacement body remains.' }],
      },
    })

    const removed = await app.request(
      `http://127.0.0.1/projects/${project.id}/sources/${fileBody.source.id}`,
      { method: 'DELETE' },
    )
    expect(removed.status).toBe(204)

    expect((await getSource(app, project.id, fileBody.source.id)).status).toBe(404)
    const afterRemove = await listSources(app, project.id)
    expect(afterRemove.body).toEqual({
      sources: [{ id: pastedBody.source.id, name: 'Quorum notes', kind: 'text' }],
    })
  })

  it('keeps prior passages when replace validation fails', async () => {
    const app = await appWithAccount()
    const project = await createProject(app)
    const ORIGINAL = 'Keep me line one.\n\nKeep me line two.'
    const created = await postJson(app, `/projects/${project.id}/sources`, {
      kind: 'text',
      name: 'Stable',
      text: ORIGINAL,
    })
    expect(created.status).toBe(201)
    const source = (await created.json()) as {
      source: { id: string; passages: { text: string }[] }
    }
    expect(source.source.passages.length).toBeGreaterThanOrEqual(2)
    expect(source.source.passages.map((p) => p.text).join('')).toBe(ORIGINAL)

    const failed = await app.request(
      `http://127.0.0.1/projects/${project.id}/sources/${source.source.id}`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'file',
          name: 'bad.pdf',
          text: 'should not replace',
        }),
      },
    )
    expect(failed.status).toBeGreaterThanOrEqual(400)
    expect(failed.status).toBeLessThan(500)

    const still = await getSource(app, project.id, source.source.id)
    expect(still.status).toBe(200)
    const stillSource =
      still.body && typeof still.body === 'object' && 'source' in still.body
        ? still.body.source
        : undefined
    expect(stillSource).toMatchObject({ id: source.source.id, name: 'Stable', kind: 'text' })
    expect(
      stillSource &&
        typeof stillSource === 'object' &&
        'passages' in stillSource &&
        Array.isArray(stillSource.passages)
        ? stillSource.passages
            .map((p) =>
              p && typeof p === 'object' && 'text' in p && typeof p.text === 'string' ? p.text : '',
            )
            .join('')
        : '',
    ).toBe(ORIGINAL)
  })

  it('scopes sources per project and leaves chat history unchanged on remove', async () => {
    const app = await appWithAccount()
    const projectA = await createProject(app)
    const projectB = await createProject(app)

    const sourceA = await postJson(app, `/projects/${projectA.id}/sources`, {
      kind: 'text',
      name: 'A only',
      text: 'Project A passage',
    })
    expect(sourceA.status).toBe(201)
    const sourceAId = ((await sourceA.json()) as { source: { id: string } }).source.id

    expect((await listSources(app, projectB.id)).body).toEqual({ sources: [] })
    expect((await getSource(app, projectB.id, sourceAId)).status).toBe(404)

    const chatRes = await app.request(`http://127.0.0.1/projects/${projectA.id}/chats`, {
      method: 'POST',
    })
    expect(chatRes.status).toBe(201)
    const chat = (await chatRes.json()) as { id: string }

    mockAnthropicApi({
      messages: () => sseResponse(assistantReply('Replica lag is normal under load.')),
    })
    const turn = await postJson(app, '/chat', {
      chatId: chat.id,
      text: 'Why might a replica lag?',
    })
    expect(turn.status).toBe(200)
    expect(await turn.text()).toContain('event: done')

    const before = await app.request(`http://127.0.0.1/chats/${chat.id}`)
    expect(before.status).toBe(200)
    const beforeBody = (await before.json()) as {
      messages: { role: string; text: string; createdAt?: number }[]
    }
    expect(beforeBody.messages).toMatchObject([
      { role: 'user', text: 'Why might a replica lag?' },
      {
        role: 'assistant',
        text: 'Replica lag is normal under load.',
      },
    ])

    const removed = await app.request(
      `http://127.0.0.1/projects/${projectA.id}/sources/${sourceAId}`,
      { method: 'DELETE' },
    )
    expect(removed.status).toBe(204)

    const after = await app.request(`http://127.0.0.1/chats/${chat.id}`)
    expect(after.status).toBe(200)
    expect(await after.json()).toMatchObject({
      messages: beforeBody.messages,
    })
    expect((await listSources(app, projectA.id)).body).toEqual({ sources: [] })
  })

  it('rejects blank bodies, unsupported extensions, and path-like file names', async () => {
    const app = await appWithAccount()
    const project = await createProject(app)

    const blank = await postJson(app, `/projects/${project.id}/sources`, {
      kind: 'text',
      name: '   ',
      text: 'content',
    })
    expect(blank.status).toBeGreaterThanOrEqual(400)
    expect(blank.status).toBeLessThan(500)

    const emptyText = await postJson(app, `/projects/${project.id}/sources`, {
      kind: 'text',
      name: 'Empty',
      text: '   ',
    })
    expect(emptyText.status).toBeGreaterThanOrEqual(400)
    expect(emptyText.status).toBeLessThan(500)

    const badExt = await postJson(app, `/projects/${project.id}/sources`, {
      kind: 'file',
      name: 'notes.pdf',
      text: 'not allowed',
    })
    expect(badExt.status).toBeGreaterThanOrEqual(400)
    expect(badExt.status).toBeLessThan(500)

    const pathName = await postJson(app, `/projects/${project.id}/sources`, {
      kind: 'file',
      name: '../secrets/notes.txt',
      text: 'no path retention',
    })
    expect(pathName.status).toBeGreaterThanOrEqual(400)
    expect(pathName.status).toBeLessThan(500)

    const absolute = await postJson(app, `/projects/${project.id}/sources`, {
      kind: 'file',
      name: '/etc/passwd.txt',
      text: 'still no',
    })
    expect(absolute.status).toBeGreaterThanOrEqual(400)
    expect(absolute.status).toBeLessThan(500)

    expect((await listSources(app, project.id)).body).toEqual({ sources: [] })

    const missingProject = await postJson(
      app,
      '/projects/00000000-0000-4000-8000-000000000099/sources',
      { kind: 'text', name: 'Orphan', text: 'no project' },
    )
    expect(missingProject.status).toBe(404)
  })
})
