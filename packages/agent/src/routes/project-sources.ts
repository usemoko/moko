import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { arktypeValidator } from '@hono/arktype-validator'
import { ProjectIdParams } from '@moko/agent-contract'
import {
  ProjectSourceConfirmBody,
  ProjectSourceCreateBody,
  ProjectSourceDetail,
  ProjectSourceListResponse,
  ProjectSourceParams,
  ProjectSourcePartialPreview,
  ProjectSourcePatchBody,
} from '@moko/agent-contract/project-sources'
import type { LearningStore } from '@moko/learning'
import { createCanvas } from '@napi-rs/canvas'
import * as mupdf from 'mupdf'
import { createWorker, type Worker } from 'tesseract.js'

import { checked, factory, failOnInvalid, noContent, normalizeJsonBody } from './shared.js'
import { fetchWebSource } from './web-source.js'

/**
 * Project sources HTTP surface (#94, #95, #96, #98): list/create/detail/rename-
 * replace/remove, PDF import with local OCR, URL import/refresh, and partial
 * PDF confirm. Passages live in the learning store; detail omits solution
 * passages while a Project problem is active/left (passagesWithheld).
 *
 * PDF replace: POST create with optional `replaceSourceId` (full → 201 same id;
 * partial → 200 preview). Confirm may pass `replaceSourceId` again.
 * Reassemble visible detail text with `source.passages.map((p) => p.text).join('')`.
 */

const require = createRequire(import.meta.url)

/** Minimum non-whitespace chars before a page counts as readable. */
const MIN_PAGE_TEXT_CHARS = 1

/** Render scale for OCR bitmaps (device pixels per PDF point). */
const OCR_RENDER_SCALE = 2

interface ExtractedPdfPage {
  text: string
  page: number
}

interface PdfExtraction {
  passages: ExtractedPdfPage[]
  unreadablePages: number[]
}

interface PendingPartialPreview {
  projectId: string
  name: string
  passages: ExtractedPdfPage[]
  unreadablePages: number[]
}

function packageRoot(specifier: string): string {
  return dirname(require.resolve(`${specifier}/package.json`))
}

function decodePdfBase64(dataBase64: string): Uint8Array {
  const trimmed = dataBase64.trim()
  const payload = trimmed.includes(',') ? trimmed.slice(trimmed.indexOf(',') + 1) : trimmed
  return Uint8Array.from(Buffer.from(payload, 'base64'))
}

function normalizeExtractedText(value: string): string {
  return value
    .replaceAll('\u00A0', ' ')
    .replaceAll(/[ \t]+/gu, ' ')
    .replaceAll(/\s+\n/gu, '\n')
    .trim()
}

/** Convert a MuPDF RGB pixmap into a PNG buffer for tesseract. */
function pixmapToPng(pixmap: mupdf.Pixmap): Buffer {
  const width = pixmap.getWidth()
  const height = pixmap.getHeight()
  const pixels = pixmap.getPixels()
  const canvas = createCanvas(width, height)
  const context = canvas.getContext('2d')
  const image = context.createImageData(width, height)
  const stride = pixels.length === width * height * 4 ? 4 : 3
  for (let i = 0, src = 0; i < width * height; i++, src += stride) {
    const dest = i * 4
    image.data[dest] = pixels[src]!
    image.data[dest + 1] = pixels[src + 1]!
    image.data[dest + 2] = pixels[src + 2]!
    image.data[dest + 3] = 255
  }
  context.putImageData(image, 0, 0)
  return canvas.toBuffer('image/png')
}

/**
 * Local text-layer + OCR extraction via MuPDF + tesseract.js.
 * Language data comes from `@tesseract.js-data/eng` on disk — no runtime
 * network. Page bitmaps stay in-process and never go to a provider.
 */
async function extractPdfPassages(pdfBytes: Uint8Array): Promise<PdfExtraction> {
  const document = mupdf.Document.openDocument(pdfBytes, 'application/pdf')
  const pageCount = document.countPages()
  const passages: ExtractedPdfPage[] = []
  const unreadablePages: number[] = []
  let ocrWorker: Worker | undefined
  const engLangPath = join(packageRoot('@tesseract.js-data/eng'), '4.0.0')

  try {
    for (let index = 0; index < pageCount; index++) {
      const pageNumber = index + 1
      const page = document.loadPage(index)
      let text = normalizeExtractedText(page.toStructuredText('preserve-whitespace').asText())

      if (text.length < MIN_PAGE_TEXT_CHARS) {
        if (ocrWorker === undefined) {
          ocrWorker = await createWorker('eng', 1, {
            // Filesystem path (not file://) so the Node adapter reads local data.
            langPath: engLangPath,
            gzip: true,
            cachePath: join(dirname(fileURLToPath(import.meta.url)), '..', '..', '.tess-cache'),
            logger: () => {},
          })
        }
        const pixmap = page.toPixmap(
          mupdf.Matrix.scale(OCR_RENDER_SCALE, OCR_RENDER_SCALE),
          mupdf.ColorSpace.DeviceRGB,
          false,
          true,
        )
        const recognized = await ocrWorker.recognize(pixmapToPng(pixmap))
        text = normalizeExtractedText(recognized.data.text)
      }

      if (text.length < MIN_PAGE_TEXT_CHARS) {
        unreadablePages.push(pageNumber)
      } else {
        passages.push({ text, page: pageNumber })
      }
    }
  } finally {
    if (ocrWorker !== undefined) {
      await ocrWorker.terminate()
    }
  }

  return { passages, unreadablePages }
}

/**
 * Builds Project sources route handlers over `learning.sources`.
 * Pending PDF partials live in this closure (previewId → payload) and are
 * consumed on confirm without re-OCR. Client sends `replaceSourceId` on
 * create and/or confirm.
 */
function createProjectSourceHandlers(learning: LearningStore) {
  const { sources } = learning
  const pendingPartials = new Map<string, PendingPartialPreview>()

  return {
    list: factory.createHandlers(arktypeValidator('param', ProjectIdParams, failOnInvalid), (c) => {
      const { projectId } = c.req.valid('param')
      const list = sources.list(projectId)
      if (list === undefined) {
        return c.json({ error: `unknown project: ${projectId}` }, 404)
      }
      return c.json(checked(ProjectSourceListResponse, { sources: list }), 200)
    }),

    create: factory.createHandlers(
      arktypeValidator('param', ProjectIdParams, failOnInvalid),
      normalizeJsonBody,
      arktypeValidator('json', ProjectSourceCreateBody, failOnInvalid),
      async (c) => {
        const { projectId } = c.req.valid('param')
        const body = c.req.valid('json')

        if (body.kind === 'text' || body.kind === 'file') {
          const detail = sources.create(projectId, body)
          if (detail === undefined) {
            return c.json({ error: `unknown project: ${projectId}` }, 404)
          }
          return c.json(checked(ProjectSourceDetail, detail), 201)
        }

        if (body.kind === 'url') {
          let fetched
          try {
            fetched = await fetchWebSource(body.url)
          } catch (error) {
            const message = error instanceof Error ? error.message : 'Could not fetch that web page'
            return c.json({ error: message }, 422)
          }
          const detail = sources.createImported(projectId, {
            kind: 'url',
            name: fetched.name,
            text: fetched.text,
            originUrl: fetched.originUrl,
            fetchedAt: fetched.fetchedAt,
          })
          if (detail === undefined) {
            return c.json({ error: `unknown project: ${projectId}` }, 404)
          }
          return c.json(checked(ProjectSourceDetail, detail), 201)
        }

        // kind === 'pdf' — optional replaceSourceId updates an existing row.
        const replaceSourceId = body.replaceSourceId
        if (replaceSourceId !== undefined) {
          const existing = sources.read(projectId, replaceSourceId)
          if (existing === undefined) {
            return c.json({ error: `unknown source: ${replaceSourceId}` }, 404)
          }
        }

        let extraction: PdfExtraction
        try {
          extraction = await extractPdfPassages(decodePdfBase64(body.dataBase64))
        } catch {
          return c.json({ error: 'Could not read that PDF' }, 422)
        }

        if (extraction.passages.length === 0) {
          return c.json({ error: 'No text could be recovered from that PDF' }, 422)
        }

        if (extraction.unreadablePages.length > 0) {
          const previewId = randomUUID()
          pendingPartials.set(previewId, {
            projectId,
            name: body.name,
            passages: extraction.passages,
            unreadablePages: extraction.unreadablePages,
          })
          return c.json(
            checked(ProjectSourcePartialPreview, {
              previewId,
              name: body.name,
              passages: extraction.passages,
              unreadablePages: extraction.unreadablePages,
            }),
            200,
          )
        }

        const imported = {
          kind: 'pdf' as const,
          name: body.name,
          passages: extraction.passages,
        }
        if (replaceSourceId !== undefined) {
          const replaced = sources.replaceImported(projectId, replaceSourceId, imported)
          if (replaced === undefined) {
            return c.json({ error: `unknown source: ${replaceSourceId}` }, 404)
          }
          return c.json(checked(ProjectSourceDetail, replaced), 201)
        }
        const detail = sources.createImported(projectId, imported)
        if (detail === undefined) {
          return c.json({ error: `unknown project: ${projectId}` }, 404)
        }
        return c.json(checked(ProjectSourceDetail, detail), 201)
      },
    ),

    /** POST …/sources/preview — confirm a pending partial PDF (create or replace). */
    preview: factory.createHandlers(
      arktypeValidator('param', ProjectIdParams, failOnInvalid),
      normalizeJsonBody,
      arktypeValidator('json', ProjectSourceConfirmBody, failOnInvalid),
      (c) => {
        const { projectId } = c.req.valid('param')
        const { previewId, replaceSourceId } = c.req.valid('json')
        const pending = pendingPartials.get(previewId)
        if (pending === undefined || pending.projectId !== projectId) {
          return c.json({ error: `unknown preview: ${previewId}` }, 404)
        }
        pendingPartials.delete(previewId)
        const imported = {
          kind: 'pdf' as const,
          name: pending.name,
          passages: pending.passages,
          unreadablePages: pending.unreadablePages,
        }
        if (replaceSourceId !== undefined) {
          const detail = sources.replaceImported(projectId, replaceSourceId, imported)
          if (detail === undefined) {
            return c.json({ error: `unknown source: ${replaceSourceId}` }, 404)
          }
          return c.json(checked(ProjectSourceDetail, detail), 200)
        }
        const detail = sources.createImported(projectId, imported)
        if (detail === undefined) {
          return c.json({ error: `unknown project: ${projectId}` }, 404)
        }
        return c.json(checked(ProjectSourceDetail, detail), 201)
      },
    ),

    get: factory.createHandlers(
      arktypeValidator('param', ProjectSourceParams, failOnInvalid),
      (c) => {
        const { projectId, sourceId } = c.req.valid('param')
        const detail = sources.read(projectId, sourceId)
        if (detail === undefined) {
          return c.json({ error: `unknown source: ${sourceId}` }, 404)
        }
        return c.json(checked(ProjectSourceDetail, detail), 200)
      },
    ),

    patch: factory.createHandlers(
      arktypeValidator('param', ProjectSourceParams, failOnInvalid),
      normalizeJsonBody,
      arktypeValidator('json', ProjectSourcePatchBody, failOnInvalid),
      (c) => {
        const { projectId, sourceId } = c.req.valid('param')
        const body = c.req.valid('json')
        const detail = sources.update(projectId, sourceId, body)
        if (detail === undefined) {
          return c.json({ error: `unknown source: ${sourceId}` }, 404)
        }
        return c.json(checked(ProjectSourceDetail, detail), 200)
      },
    ),

    delete: factory.createHandlers(
      arktypeValidator('param', ProjectSourceParams, failOnInvalid),
      (c) => {
        const { projectId, sourceId } = c.req.valid('param')
        if (!sources.remove(projectId, sourceId)) {
          return c.json({ error: `unknown source: ${sourceId}` }, 404)
        }
        return noContent()
      },
    ),

    /**
     * Re-fetch a stored URL source now. Replaces text + fetchedAt only;
     * preserves learner rename. Never automatic.
     */
    refresh: factory.createHandlers(
      arktypeValidator('param', ProjectSourceParams, failOnInvalid),
      async (c) => {
        const { projectId, sourceId } = c.req.valid('param')
        const existing = sources.read(projectId, sourceId)
        if (existing === undefined) {
          return c.json({ error: `unknown source: ${sourceId}` }, 404)
        }
        if (existing.source.kind !== 'url' || existing.source.originUrl === undefined) {
          return c.json({ error: `source is not a refreshable URL: ${sourceId}` }, 422)
        }
        let fetched
        try {
          fetched = await fetchWebSource(existing.source.originUrl)
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Could not fetch that web page'
          return c.json({ error: message }, 422)
        }
        const detail = sources.refreshUrl(projectId, sourceId, {
          text: fetched.text,
          fetchedAt: fetched.fetchedAt,
        })
        if (detail === undefined) {
          return c.json({ error: `unknown source: ${sourceId}` }, 404)
        }
        return c.json(checked(ProjectSourceDetail, detail), 200)
      },
    ),
  }
}

export { createProjectSourceHandlers }
