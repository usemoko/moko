import { describe, it } from 'vite-plus/test'

import {
  ProjectSourceConfirmBody,
  ProjectSourceCreateBody,
  ProjectSourceDetail,
  ProjectSourceListResponse,
  ProjectSourceMetadata,
  ProjectSourcePartialPreview,
  ProjectSourcePatchBody,
} from '../src/project-sources'
import { expectRejected, expectRoundTrip } from './roundtrip'

/**
 * Project sources arktype seam (#94, #95, #96): list/detail/create/patch,
 * PDF/url coverage fields, and partial-preview confirm bodies.
 */

const SOURCE_ID = '550e8400-e29b-41d4-a716-446655440003'
const PROJECT_ID = '550e8400-e29b-41d4-a716-446655440004'
const PREVIEW_ID = '550e8400-e29b-41d4-a716-446655440005'

describe('project sources text list and detail (#94)', () => {
  it('round-trips text list and detail', () => {
    const summary = { id: SOURCE_ID, name: 'Notes', kind: 'text' } as const
    expectRoundTrip(ProjectSourceMetadata, summary)
    expectRoundTrip(ProjectSourceListResponse, { sources: [summary] })
    expectRoundTrip(ProjectSourceDetail, {
      source: {
        id: SOURCE_ID,
        name: 'Notes',
        kind: 'text',
        passages: [{ text: 'First.\n\n' }, { text: 'Second.' }],
      },
    })
  })

  it('rejects extra detail keys', () => {
    expectRejected(ProjectSourceDetail, {
      source: {
        id: SOURCE_ID,
        name: 'Notes',
        kind: 'text',
        passages: [{ text: 'x' }],
        path: '/etc/passwd',
      },
    })
  })
})

describe('project sources pdf and url coverage (#95, #96)', () => {
  it('round-trips pdf detail and list coverage', () => {
    expectRoundTrip(ProjectSourceDetail, {
      source: {
        id: SOURCE_ID,
        name: 'paper.pdf',
        kind: 'pdf',
        passages: [{ text: 'Page body', page: 1 }],
        unreadablePages: [2],
      },
    })
    expectRoundTrip(ProjectSourceListResponse, {
      sources: [{ id: SOURCE_ID, name: 'paper.pdf', kind: 'pdf', unreadablePages: [2] }],
    })
  })

  it('round-trips url list coverage', () => {
    expectRoundTrip(ProjectSourceListResponse, {
      sources: [
        {
          id: SOURCE_ID,
          name: 'example.com',
          kind: 'url',
          originUrl: 'https://example.com/post',
          fetchedAt: 1_700_000_000_000,
        },
      ],
    })
  })
})

describe('project sources create bodies (#94, #95)', () => {
  it('round-trips text, file, pdf, url, and pdf replace create bodies', () => {
    expectRoundTrip(ProjectSourceCreateBody, {
      kind: 'text',
      name: 'Notes',
      text: 'First.\n\nSecond.',
    })
    expectRoundTrip(ProjectSourceCreateBody, {
      kind: 'file',
      name: 'notes.md',
      text: '# Title',
    })
    expectRoundTrip(ProjectSourceCreateBody, {
      kind: 'pdf',
      name: 'paper.pdf',
      dataBase64: 'JVBERi0x',
    })
    expectRoundTrip(ProjectSourceCreateBody, {
      kind: 'pdf',
      name: 'paper.pdf',
      dataBase64: 'JVBERi0x',
      replaceSourceId: SOURCE_ID,
    })
    expectRoundTrip(ProjectSourceCreateBody, {
      kind: 'url',
      url: 'https://example.com/post',
    })
  })

  it('rejects blank names, empty text, and bad replace ids', () => {
    expectRejected(ProjectSourceCreateBody, { kind: 'text', name: '   ', text: 'x' })
    expectRejected(ProjectSourceCreateBody, { kind: 'text', name: 'Notes', text: '   ' })
    expectRejected(ProjectSourceCreateBody, {
      kind: 'file',
      name: `../${PROJECT_ID}.txt`,
      text: 'x',
    })
    expectRejected(ProjectSourceCreateBody, { kind: 'pdf', name: '   ', dataBase64: 'x' })
    expectRejected(ProjectSourceCreateBody, {
      kind: 'pdf',
      name: 'paper.pdf',
      dataBase64: 'x',
      replaceSourceId: 'not-a-uuid',
    })
    expectRejected(ProjectSourceCreateBody, { kind: 'url', url: 'not-a-url' })
  })
})

describe('project sources patch bodies (#94)', () => {
  it('round-trips rename and full-replace patch bodies', () => {
    expectRoundTrip(ProjectSourcePatchBody, { name: 'Renamed' })
    expectRoundTrip(ProjectSourcePatchBody, {
      kind: 'file',
      name: 'replacement.txt',
      text: 'Replaced body',
    })
  })

  it('rejects blank rename and pdf patch bodies', () => {
    expectRejected(ProjectSourcePatchBody, { name: '   ' })
    expectRejected(ProjectSourcePatchBody, {
      kind: 'pdf',
      name: 'x.pdf',
      dataBase64: 'JVBERi0x',
    })
  })
})

describe('project sources partial PDF preview (#95)', () => {
  it('round-trips preview and confirm bodies including replace', () => {
    expectRoundTrip(ProjectSourcePartialPreview, {
      previewId: PREVIEW_ID,
      name: 'scan.pdf',
      passages: [{ text: 'Readable page', page: 1 }],
      unreadablePages: [2, 3],
    })
    expectRoundTrip(ProjectSourceConfirmBody, { previewId: PREVIEW_ID })
    expectRoundTrip(ProjectSourceConfirmBody, {
      previewId: PREVIEW_ID,
      replaceSourceId: SOURCE_ID,
    })
  })

  it('rejects blank preview names and non-uuid ids', () => {
    expectRejected(ProjectSourcePartialPreview, {
      previewId: PREVIEW_ID,
      name: '   ',
      passages: [{ text: 'x', page: 1 }],
      unreadablePages: [],
    })
    expectRejected(ProjectSourceConfirmBody, { previewId: 'not-a-uuid' })
    expectRejected(ProjectSourceConfirmBody, {
      previewId: PREVIEW_ID,
      replaceSourceId: 'not-a-uuid',
    })
  })
})
