/* oxlint-disable no-redeclare -- arktype schema const + inferred type share export names */
import { type } from 'arktype'

import { EpochMs, NonBlankString, ProjectId } from './index.js'
import { lazy } from './lazy.js'

const SourceId = lazy(() => type('string.uuid'))
type SourceId = typeof SourceId.infer

const ProjectSourceParams = lazy(() => type({ projectId: ProjectId, sourceId: SourceId }))
type ProjectSourceParams = typeof ProjectSourceParams.infer

const ProjectSourceKind = lazy(() => type("'text' | 'file' | 'pdf' | 'url'"))
type ProjectSourceKind = typeof ProjectSourceKind.infer

const FileSourceName = lazy(() =>
  NonBlankString.narrow((value, ctx) => {
    if (/[/\\]/u.test(value)) {
      return ctx.reject({ expected: 'a basename without path separators', actual: value })
    }
    if (!/\.(?:txt|md|markdown)$/iu.test(value)) {
      return ctx.reject({
        expected: 'a .txt, .md, or .markdown basename',
        actual: value,
      })
    }
    return true
  }),
)

const PageNumber = lazy(() => type('number.integer >= 1'))
type PageNumber = typeof PageNumber.infer

const ProjectSourcePassage = lazy(() =>
  type({
    '+': 'reject',
    text: 'string',
    'page?': PageNumber,
  }),
)
type ProjectSourcePassage = typeof ProjectSourcePassage.infer

const ProjectSourceCoverageFields = {
  'originUrl?': 'string',
  'fetchedAt?': EpochMs,
  'unreadablePages?': lazy(() => PageNumber.array()),
} as const

const ProjectSourceMetadata = lazy(() =>
  type({
    '+': 'reject',
    id: SourceId,
    name: NonBlankString,
    kind: ProjectSourceKind,
    ...ProjectSourceCoverageFields,
  }),
)
type ProjectSourceMetadata = typeof ProjectSourceMetadata.infer

const ProjectSource = lazy(() =>
  type({
    '+': 'reject',
    id: SourceId,
    name: NonBlankString,
    kind: ProjectSourceKind,
    passages: ProjectSourcePassage.array(),
    'passagesWithheld?': 'true',
    ...ProjectSourceCoverageFields,
  }),
)
type ProjectSource = typeof ProjectSource.infer

const ProjectSourceListResponse = lazy(() =>
  type({
    '+': 'reject',
    sources: ProjectSourceMetadata.array(),
  }),
)
type ProjectSourceListResponse = typeof ProjectSourceListResponse.infer

const ProjectSourceDetail = lazy(() => type({ '+': 'reject', source: ProjectSource }))
type ProjectSourceDetail = typeof ProjectSourceDetail.infer

const ProjectSourceCreateBody = lazy(() =>
  type({
    '+': 'reject',
    kind: "'text'",
    name: NonBlankString,
    text: NonBlankString,
  })
    .or({
      '+': 'reject',
      kind: "'file'",
      name: FileSourceName,
      text: NonBlankString,
    })
    .or({
      '+': 'reject',
      kind: "'pdf'",
      name: NonBlankString,
      dataBase64: NonBlankString,
      'replaceSourceId?': SourceId,
    })
    .or({
      '+': 'reject',
      kind: "'url'",
      url: 'string.url',
    }),
)
type ProjectSourceCreateBody = typeof ProjectSourceCreateBody.infer

const ProjectSourcePatchBody = lazy(() =>
  type({
    '+': 'reject',
    name: NonBlankString,
  })
    .or({
      '+': 'reject',
      kind: "'text'",
      name: NonBlankString,
      text: NonBlankString,
    })
    .or({
      '+': 'reject',
      kind: "'file'",
      name: FileSourceName,
      text: NonBlankString,
    }),
)
type ProjectSourcePatchBody = typeof ProjectSourcePatchBody.infer

const ProjectSourcePartialPreview = lazy(() =>
  type({
    '+': 'reject',
    previewId: SourceId,
    name: NonBlankString,
    passages: ProjectSourcePassage.array(),
    unreadablePages: PageNumber.array(),
  }),
)
type ProjectSourcePartialPreview = typeof ProjectSourcePartialPreview.infer

const ProjectSourceConfirmBody = lazy(() =>
  type({
    '+': 'reject',
    previewId: SourceId,
    'replaceSourceId?': SourceId,
  }),
)
type ProjectSourceConfirmBody = typeof ProjectSourceConfirmBody.infer

export {
  FileSourceName,
  PageNumber,
  ProjectSource,
  ProjectSourceConfirmBody,
  ProjectSourceCreateBody,
  ProjectSourceDetail,
  ProjectSourceKind,
  ProjectSourceListResponse,
  ProjectSourceMetadata,
  ProjectSourceParams,
  ProjectSourcePartialPreview,
  ProjectSourcePassage,
  ProjectSourcePatchBody,
  SourceId,
}
