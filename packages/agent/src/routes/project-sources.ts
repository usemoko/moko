import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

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
  SourceId,
} from '@moko/agent-contract/project-sources'
import type { LearningStore } from '@moko/learning'
import { type } from 'arktype'
import { bodyLimit } from 'hono/body-limit'
import type { Worker } from 'tesseract.js'

import { checked, factory, failOnInvalid, noContent, normalizeJsonBody } from './shared.js'
import { fetchWebSource } from './web-source.js'

const require = createRequire(import.meta.url)

const MIN_PAGE_TEXT_CHARS = 1

const OCR_RENDER_SCALE = 2

const MAX_PDF_BYTES = 20 * 1024 * 1024
const MAX_UPLOAD_BODY_BYTES = Math.ceil((MAX_PDF_BYTES * 4) / 3) + 64 * 1024
const MAX_PDF_PAGES = 200
const MAX_RENDER_PIXELS = 4096 * 4096

const PENDING_PREVIEW_TTL_MS = 15 * 60 * 1000
const MAX_PENDING_PREVIEWS = 16
const MAX_PENDING_PREVIEW_TEXT_BYTES = 8 * 1024 * 1024

const ProjectSourcePreviewParams = ProjectIdParams.and(type({ previewId: SourceId }))

class PdfLimitError extends Error {}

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
  replaceSourceId: string | undefined
  passages: ExtractedPdfPage[]
  unreadablePages: number[]
  retainedBytes: number
  createdAt: number
}

function packageRoot(specifier: string): string {
  return dirname(require.resolve(`${specifier}/package.json`))
}

function decodePdfBase64(dataBase64: string): Uint8Array {
  const trimmed = dataBase64.trim()
  const payload = trimmed.includes(',') ? trimmed.slice(trimmed.indexOf(',') + 1) : trimmed
  const bytes = Buffer.from(payload, 'base64')
  if (bytes.byteLength > MAX_PDF_BYTES) {
    throw new PdfLimitError(
      `PDF is too large: ${bytes.byteLength} bytes exceeds the ${MAX_PDF_BYTES} byte limit`,
    )
  }
  return bytes
}

function normalizeExtractedText(value: string): string {
  return value
    .replaceAll('\u00A0', ' ')
    .replaceAll(/[ \t]+/gu, ' ')
    .replaceAll(/\s+\n/gu, '\n')
    .trim()
}

async function extractPdfPassages(pdfBytes: Uint8Array): Promise<PdfExtraction> {
  const mupdf = await import('mupdf')
  const document = mupdf.Document.openDocument(pdfBytes, 'application/pdf')
  const pageCount = document.countPages()
  if (pageCount > MAX_PDF_PAGES) {
    throw new PdfLimitError(
      `PDF has too many pages: ${pageCount} exceeds the ${MAX_PDF_PAGES} page limit`,
    )
  }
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
        const [x0, y0, x1, y1] = page.getBounds()
        const width = Math.ceil(x1 * OCR_RENDER_SCALE) - Math.floor(x0 * OCR_RENDER_SCALE)
        const height = Math.ceil(y1 * OCR_RENDER_SCALE) - Math.floor(y0 * OCR_RENDER_SCALE)
        if (
          !Number.isFinite(width * height) ||
          width <= 0 ||
          height <= 0 ||
          width * height > MAX_RENDER_PIXELS
        ) {
          throw new PdfLimitError(
            `PDF page ${pageNumber} exceeds the ${MAX_RENDER_PIXELS} pixel render limit`,
          )
        }
        if (ocrWorker === undefined) {
          const { createWorker } = await import('tesseract.js')
          ocrWorker = await createWorker('eng', 1, {
            langPath: engLangPath,
            gzip: true,
            cacheMethod: 'none',
            logger: () => {},
          })
        }
        const pixmap = page.toPixmap(
          mupdf.Matrix.scale(OCR_RENDER_SCALE, OCR_RENDER_SCALE),
          mupdf.ColorSpace.DeviceRGB,
          false,
          true,
        )
        const recognized = await ocrWorker.recognize(Buffer.from(pixmap.asPNG()))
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

function createProjectSourceHandlers(learning: LearningStore) {
  const { sources } = learning
  const pendingPartials = new Map<string, PendingPartialPreview>()

  function prunePendingPreviews(now: number): void {
    for (const [id, pending] of pendingPartials) {
      if (now - pending.createdAt > PENDING_PREVIEW_TTL_MS) {
        pendingPartials.delete(id)
      }
    }
    let retained = 0
    for (const pending of pendingPartials.values()) {
      retained += pending.retainedBytes
    }
    while (
      pendingPartials.size > MAX_PENDING_PREVIEWS ||
      retained > MAX_PENDING_PREVIEW_TEXT_BYTES
    ) {
      let oldestId: string | undefined
      let oldestAt = Number.POSITIVE_INFINITY
      for (const [id, pending] of pendingPartials) {
        if (pending.createdAt < oldestAt) {
          oldestAt = pending.createdAt
          oldestId = id
        }
      }
      if (oldestId === undefined) {
        break
      }
      const evicted = pendingPartials.get(oldestId)
      pendingPartials.delete(oldestId)
      retained -= evicted?.retainedBytes ?? 0
    }
  }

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
      bodyLimit({
        maxSize: MAX_UPLOAD_BODY_BYTES,
        onError: (c) =>
          c.json(
            {
              error: `Upload is too large: request body exceeds the ${MAX_UPLOAD_BODY_BYTES} byte limit`,
            },
            413,
          ),
      }),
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

        if (sources.list(projectId) === undefined) {
          return c.json({ error: `unknown project: ${projectId}` }, 404)
        }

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
        } catch (error) {
          if (error instanceof PdfLimitError) {
            return c.json({ error: error.message }, 413)
          }
          return c.json({ error: 'Could not read that PDF' }, 422)
        }

        if (extraction.passages.length === 0) {
          return c.json({ error: 'No text could be recovered from that PDF' }, 422)
        }

        if (extraction.unreadablePages.length > 0) {
          const retainedBytes = extraction.passages.reduce(
            (total, passage) => total + passage.text.length * 2,
            body.name.length * 2 + extraction.unreadablePages.length * 8,
          )
          if (retainedBytes > MAX_PENDING_PREVIEW_TEXT_BYTES) {
            return c.json(
              {
                error: `Recovered text is too large to hold for preview: exceeds the ${MAX_PENDING_PREVIEW_TEXT_BYTES} byte limit`,
              },
              413,
            )
          }
          const now = Date.now()
          prunePendingPreviews(now)
          const previewId = randomUUID()
          pendingPartials.set(previewId, {
            projectId,
            name: body.name,
            replaceSourceId,
            passages: extraction.passages,
            unreadablePages: extraction.unreadablePages,
            retainedBytes,
            createdAt: now,
          })
          prunePendingPreviews(now)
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

    preview: factory.createHandlers(
      arktypeValidator('param', ProjectIdParams, failOnInvalid),
      normalizeJsonBody,
      arktypeValidator('json', ProjectSourceConfirmBody, failOnInvalid),
      (c) => {
        const { projectId } = c.req.valid('param')
        const { previewId, replaceSourceId } = c.req.valid('json')
        prunePendingPreviews(Date.now())
        const pending = pendingPartials.get(previewId)
        if (pending === undefined || pending.projectId !== projectId) {
          return c.json({ error: `unknown preview: ${previewId}` }, 404)
        }
        if (replaceSourceId !== undefined && replaceSourceId !== pending.replaceSourceId) {
          return c.json({ error: `preview is not bound to source: ${replaceSourceId}` }, 422)
        }
        pendingPartials.delete(previewId)
        const imported = {
          kind: 'pdf' as const,
          name: pending.name,
          passages: pending.passages,
          unreadablePages: pending.unreadablePages,
        }
        if (pending.replaceSourceId !== undefined) {
          const detail = sources.replaceImported(projectId, pending.replaceSourceId, imported)
          if (detail === undefined) {
            return c.json({ error: `unknown source: ${pending.replaceSourceId}` }, 404)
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

    discardPreview: factory.createHandlers(
      arktypeValidator('param', ProjectSourcePreviewParams, failOnInvalid),
      (c) => {
        const { projectId, previewId } = c.req.valid('param')
        prunePendingPreviews(Date.now())
        const pending = pendingPartials.get(previewId)
        if (pending === undefined || pending.projectId !== projectId) {
          return c.json({ error: `unknown preview: ${previewId}` }, 404)
        }
        pendingPartials.delete(previewId)
        return noContent()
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

export { createProjectSourceHandlers, decodePdfBase64, extractPdfPassages, PdfLimitError }
