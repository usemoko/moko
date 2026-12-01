import { createCredentialStore } from '@moko/agent-auth'
import type { AuthCredentialStore } from '@moko/agent-auth'
import { createLearningStore } from '@moko/learning'
import type { LearningStore } from '@moko/learning'
import { createCanvas } from '@napi-rs/canvas'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { createAgentServer } from '../src/index'
import type { AgentApp } from '../src/index'
import { createSession } from '../src/session'
import { assistantReply, CHAT_CREDENTIAL, mockAnthropicApi, sseResponse } from './chat/helpers'
import { createTempCredentialStore, postJson } from './helpers'
import type { TempCredentialStore } from './helpers'

/**
 * HTTP seam tests for Project Sources (#94, #95, #96): paste/file/PDF import,
 * open, rename, replace (incl. PDF via replaceSourceId), remove, partial OCR
 * confirm, URL rename-then-refresh, project scoping, and chat history
 * independence. Fetch is stubbed; PDF OCR uses local language data only.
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
      text: 'Project A passage about replica lag',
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
      grounding: 'general-help',
    })
    expect(turn.status).toBe(200)
    const turnBody = await turn.text()
    expect(turnBody).toContain('event: done')
    expect(turnBody).toContain('"kind":"general-help"')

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

/** Build a small text-layer PDF and return its base64. */
async function textLayerPdfBase64(pages: string[]): Promise<string> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (const line of pages) {
    const page = doc.addPage([420, 200])
    page.drawText(line, { x: 40, y: 140, size: 14, font })
  }
  return Buffer.from(await doc.save()).toString('base64')
}

/** Build an image-only (scanned) PDF from canvas text. */
async function scannedPdfBase64(line: string): Promise<string> {
  const canvas = createCanvas(480, 140)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, 480, 140)
  ctx.fillStyle = 'black'
  ctx.font = '28px sans-serif'
  ctx.fillText(line, 24, 80)
  const png = canvas.toBuffer('image/png')
  const doc = await PDFDocument.create()
  const image = await doc.embedPng(png)
  const page = doc.addPage([480, 140])
  page.drawImage(image, { x: 0, y: 0, width: 480, height: 140 })
  return Buffer.from(await doc.save()).toString('base64')
}

/** Blank white page PDF — no recoverable text. */
async function emptyPdfBase64(): Promise<string> {
  const canvas = createCanvas(200, 200)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, 200, 200)
  const png = canvas.toBuffer('image/png')
  const doc = await PDFDocument.create()
  const image = await doc.embedPng(png)
  const page = doc.addPage([200, 200])
  page.drawImage(image, { x: 0, y: 0, width: 200, height: 200 })
  return Buffer.from(await doc.save()).toString('base64')
}

/** Page 1 text-layer + page 2 blank scan → partial coverage. */
async function partialPdfBase64(): Promise<string> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const readable = doc.addPage([420, 200])
  readable.drawText('Readable partial page about quorum.', { x: 40, y: 140, size: 14, font })
  const blank = createCanvas(200, 200)
  const ctx = blank.getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, 200, 200)
  const image = await doc.embedPng(blank.toBuffer('image/png'))
  const unreadable = doc.addPage([200, 200])
  unreadable.drawImage(image, { x: 0, y: 0, width: 200, height: 200 })
  return Buffer.from(await doc.save()).toString('base64')
}

describe('Project sources PDF import (#95)', () => {
  it('imports a text-layer PDF with per-page passages', async () => {
    const app = await appWithAccount()
    const project = await createProject(app)
    const dataBase64 = await textLayerPdfBase64([
      'Quorum stale reads on page one.',
      'Consensus notes on page two.',
    ])

    const created = await postJson(app, `/projects/${project.id}/sources`, {
      kind: 'pdf',
      name: 'quorum.pdf',
      dataBase64,
    })
    expect(created.status).toBe(201)
    const body = (await created.json()) as {
      source: {
        id: string
        name: string
        kind: string
        passages: { text: string; page?: number }[]
      }
    }
    expect(body.source.kind).toBe('pdf')
    expect(body.source.name).toBe('quorum.pdf')
    expect(body.source.passages).toHaveLength(2)
    expect(body.source.passages[0]).toMatchObject({
      page: 1,
      text: expect.stringContaining('Quorum stale reads'),
    })
    expect(body.source.passages[1]).toMatchObject({
      page: 2,
      text: expect.stringContaining('Consensus notes'),
    })

    const listed = await listSources(app, project.id)
    expect(listed.body).toEqual({
      sources: [{ id: body.source.id, name: 'quorum.pdf', kind: 'pdf' }],
    })
  })

  it('OCRs a scanned PDF locally with no network access', async () => {
    const app = await appWithAccount()
    const project = await createProject(app)
    const dataBase64 = await scannedPdfBase64('SCANNED QUORUM TEXT')

    const originalFetch = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      throw new Error(`network blocked during OCR: ${String(input)}`)
    }) as typeof fetch

    try {
      const created = await postJson(app, `/projects/${project.id}/sources`, {
        kind: 'pdf',
        name: 'scan.pdf',
        dataBase64,
      })
      expect(created.status).toBe(201)
      const body = (await created.json()) as {
        source: { kind: string; passages: { text: string; page?: number }[] }
      }
      expect(body.source.kind).toBe('pdf')
      expect(body.source.passages).toHaveLength(1)
      expect(body.source.passages[0]?.page).toBe(1)
      expect(body.source.passages[0]?.text.toUpperCase()).toContain('SCANNED')
      expect(body.source.passages[0]?.text.toUpperCase()).toContain('QUORUM')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('rejects a PDF with zero recoverable text', async () => {
    const app = await appWithAccount()
    const project = await createProject(app)
    const dataBase64 = await emptyPdfBase64()

    const rejected = await postJson(app, `/projects/${project.id}/sources`, {
      kind: 'pdf',
      name: 'blank.pdf',
      dataBase64,
    })
    expect(rejected.status).toBe(422)
    const body = (await rejected.json()) as { error: string }
    expect(body.error).toMatch(/no text/i)
    expect((await listSources(app, project.id)).body).toEqual({ sources: [] })
  })

  it('returns a partial preview for review and confirms without re-OCR', async () => {
    const app = await appWithAccount()
    const project = await createProject(app)
    const other = await createProject(app)
    const dataBase64 = await partialPdfBase64()

    const previewRes = await postJson(app, `/projects/${project.id}/sources`, {
      kind: 'pdf',
      name: 'partial.pdf',
      dataBase64,
    })
    expect(previewRes.status).toBe(200)
    const preview = (await previewRes.json()) as {
      previewId: string
      name: string
      passages: { text: string; page?: number }[]
      unreadablePages: number[]
    }
    expect(preview.name).toBe('partial.pdf')
    expect(preview.previewId).toBeTruthy()
    expect(preview.passages.length).toBeGreaterThanOrEqual(1)
    expect(preview.passages[0]?.page).toBe(1)
    expect(preview.passages[0]?.text).toMatch(/Readable partial page/i)
    expect(preview.unreadablePages).toEqual([2])
    // Partial preview must not create a source yet.
    expect((await listSources(app, project.id)).body).toEqual({ sources: [] })

    const wrongProject = await postJson(app, `/projects/${other.id}/sources/preview`, {
      previewId: preview.previewId,
    })
    expect(wrongProject.status).toBe(404)

    const confirmed = await postJson(app, `/projects/${project.id}/sources/preview`, {
      previewId: preview.previewId,
    })
    expect(confirmed.status).toBe(201)
    const body = (await confirmed.json()) as {
      source: {
        id: string
        kind: string
        name: string
        passages: { text: string; page?: number }[]
        unreadablePages?: number[]
      }
    }
    expect(body.source.kind).toBe('pdf')
    expect(body.source.name).toBe('partial.pdf')
    expect(body.source.passages[0]?.page).toBe(1)
    expect(body.source.unreadablePages).toEqual([2])

    expect((await listSources(app, project.id)).body).toEqual({
      sources: [
        {
          id: body.source.id,
          name: 'partial.pdf',
          kind: 'pdf',
          unreadablePages: [2],
        },
      ],
    })

    // Preview is consumed — second confirm is 404.
    const reuse = await postJson(app, `/projects/${project.id}/sources/preview`, {
      previewId: preview.previewId,
    })
    expect(reuse.status).toBe(404)
  })

  it('replaces an existing source with a full PDF in place', async () => {
    const app = await appWithAccount()
    const project = await createProject(app)
    const original = await postJson(app, `/projects/${project.id}/sources`, {
      kind: 'text',
      name: 'Old notes',
      text: 'Prior body that must leave.',
    })
    expect(original.status).toBe(201)
    const originalJson = await original.json()
    expect(originalJson).toMatchObject({ source: { id: expect.any(String) } })
    const originalId = (originalJson as { source: { id: string } }).source.id

    const replaced = await postJson(app, `/projects/${project.id}/sources`, {
      kind: 'pdf',
      name: 'replacement.pdf',
      dataBase64: await textLayerPdfBase64(['Replacement page one body.']),
      replaceSourceId: originalId,
    })
    expect(replaced.status).toBe(201)
    const body = (await replaced.json()) as {
      source: {
        id: string
        name: string
        kind: string
        passages: { text: string; page?: number }[]
      }
    }
    expect(body.source.id).toBe(originalId)
    expect(body.source.kind).toBe('pdf')
    expect(body.source.name).toBe('replacement.pdf')
    expect(body.source.passages).toHaveLength(1)
    expect(body.source.passages[0]).toMatchObject({
      page: 1,
      text: expect.stringContaining('Replacement page one'),
    })
    expect((await listSources(app, project.id)).body).toEqual({
      sources: [{ id: originalId, name: 'replacement.pdf', kind: 'pdf' }],
    })
  })

  it('replaces via partial PDF preview confirm without creating a second row', async () => {
    const app = await appWithAccount()
    const project = await createProject(app)
    const original = await postJson(app, `/projects/${project.id}/sources`, {
      kind: 'text',
      name: 'To replace',
      text: 'Seed body.',
    })
    expect(original.status).toBe(201)
    const originalJson = await original.json()
    const originalId = (originalJson as { source: { id: string } }).source.id

    const previewRes = await postJson(app, `/projects/${project.id}/sources`, {
      kind: 'pdf',
      name: 'partial-replace.pdf',
      dataBase64: await partialPdfBase64(),
      replaceSourceId: originalId,
    })
    expect(previewRes.status).toBe(200)
    const preview = (await previewRes.json()) as {
      previewId: string
      unreadablePages: number[]
    }
    expect(preview.unreadablePages).toEqual([2])
    expect((await listSources(app, project.id)).body).toEqual({
      sources: [{ id: originalId, name: 'To replace', kind: 'text' }],
    })

    const confirmed = await postJson(app, `/projects/${project.id}/sources/preview`, {
      previewId: preview.previewId,
      replaceSourceId: originalId,
    })
    expect(confirmed.status).toBe(200)
    const body = (await confirmed.json()) as {
      source: { id: string; kind: string; name: string; unreadablePages?: number[] }
    }
    expect(body.source.id).toBe(originalId)
    expect(body.source.kind).toBe('pdf')
    expect(body.source.name).toBe('partial-replace.pdf')
    expect(body.source.unreadablePages).toEqual([2])
    expect((await listSources(app, project.id)).body).toEqual({
      sources: [
        {
          id: originalId,
          name: 'partial-replace.pdf',
          kind: 'pdf',
          unreadablePages: [2],
        },
      ],
    })
  })

  it('keeps prior passages when PDF replace recovers zero text', async () => {
    const app = await appWithAccount()
    const project = await createProject(app)
    const original = await postJson(app, `/projects/${project.id}/sources`, {
      kind: 'text',
      name: 'Keep me',
      text: 'Must remain after failed PDF replace.',
    })
    expect(original.status).toBe(201)
    const originalId = ((await original.json()) as { source: { id: string } }).source.id

    const rejected = await postJson(app, `/projects/${project.id}/sources`, {
      kind: 'pdf',
      name: 'blank.pdf',
      dataBase64: await emptyPdfBase64(),
      replaceSourceId: originalId,
    })
    expect(rejected.status).toBe(422)
    const detail = await getSource(app, project.id, originalId)
    expect(detail.status).toBe(200)
    expect(detail.body).toMatchObject({
      source: {
        id: originalId,
        name: 'Keep me',
        kind: 'text',
        passages: [{ text: 'Must remain after failed PDF replace.' }],
      },
    })
  })

  it('preserves a learner rename across URL refresh', async () => {
    let generation = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        generation += 1
        const title = generation === 1 ? 'Fetched Title A' : 'Fetched Title B'
        const copy =
          generation === 1
            ? '<main><p>first copy of the page</p></main>'
            : '<main><p>second copy of the page</p></main>'
        return new Response(
          `<!doctype html><html><head><title>${title}</title></head><body>${copy}</body></html>`,
          { status: 200, headers: { 'content-type': 'text/html' } },
        )
      }),
    )

    const app = await appWithAccount()
    const project = await createProject(app)
    const created = await postJson(app, `/projects/${project.id}/sources`, {
      kind: 'url',
      url: 'https://example.com/rename-refresh',
    })
    expect(created.status).toBe(201)
    const first = (
      (await created.json()) as {
        source: { id: string; name: string; fetchedAt?: number }
      }
    ).source
    expect(first.name).toBe('Fetched Title A')

    const renamed = await app.request(
      `http://127.0.0.1/projects/${project.id}/sources/${first.id}`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'My saved name' }),
      },
    )
    expect(renamed.status).toBe(200)

    const refreshed = await postJson(app, `/projects/${project.id}/sources/${first.id}/refresh`, {})
    expect(refreshed.status).toBe(200)
    const second = (
      (await refreshed.json()) as {
        source: {
          id: string
          name: string
          passages: { text: string }[]
          fetchedAt?: number
        }
      }
    ).source
    expect(second.id).toBe(first.id)
    expect(second.name).toBe('My saved name')
    expect(second.passages.map((p) => p.text).join('')).toContain('second copy')
    expect(second.fetchedAt).toBeGreaterThanOrEqual(first.fetchedAt as number)
    expect(generation).toBe(2)
  })
})
