/* oxlint-disable no-redeclare -- arktype schema const + inferred type share export names */
import { type } from 'arktype'

/**
 * Shared arktype contract for Project sources HTTP (#94, #95, #96, #98).
 * Browser-safe: arktype only. Import via `@moko/agent-contract/project-sources`.
 *
 * Detail `passages[].text` reassemble with `passages.map((p) => p.text).join('')`
 * (separators live on adjacent passages; no extra glue). PDF passages carry `page`.
 * `passagesWithheld` marks omitted solution passages; internal passage ids stay off-wire.
 *
 * PDF replace: POST create with optional `replaceSourceId`; confirm may repeat it.
 * PATCH is rename / text / file only.
 */
import { EpochMs, NonBlankString, ProjectId } from './index.js'

/** Source public id (UUID). */
const SourceId = type('string.uuid')
type SourceId = typeof SourceId.infer

/** Path params naming one source under a Project. */
const ProjectSourceParams = type({ projectId: ProjectId, sourceId: SourceId })
type ProjectSourceParams = typeof ProjectSourceParams.infer

/** Stored source kind: paste, file, PDF import, or fetched URL. */
const ProjectSourceKind = type("'text' | 'file' | 'pdf' | 'url'")
type ProjectSourceKind = typeof ProjectSourceKind.infer

/**
 * Selected file basename only: no path separators; extension .txt / .md /
 * .markdown (case-insensitive). Used when kind is `file`.
 */
const FileSourceName = NonBlankString.narrow((value, ctx) => {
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
})

/** 1-based PDF page number. */
const PageNumber = type('number.integer >= 1')
type PageNumber = typeof PageNumber.infer

/** One ordered passage of source text; PDF imports set `page` on every passage. */
const ProjectSourcePassage = type({
  '+': 'reject',
  text: 'string',
  'page?': PageNumber,
})
type ProjectSourcePassage = typeof ProjectSourcePassage.infer

/** Optional fetch/coverage metadata shared by list rows and detail. */
const ProjectSourceCoverageFields = {
  'originUrl?': 'string',
  'fetchedAt?': EpochMs,
  'unreadablePages?': PageNumber.array(),
} as const

/** List-row metadata (no passages). */
const ProjectSourceMetadata = type({
  '+': 'reject',
  id: SourceId,
  name: NonBlankString,
  kind: ProjectSourceKind,
  ...ProjectSourceCoverageFields,
})
type ProjectSourceMetadata = typeof ProjectSourceMetadata.infer

/** Full source record returned by GET detail / POST / PATCH. */
const ProjectSource = type({
  '+': 'reject',
  id: SourceId,
  name: NonBlankString,
  kind: ProjectSourceKind,
  passages: ProjectSourcePassage.array(),
  /** True when solution passages for an unfinished problem are omitted. */
  'passagesWithheld?': 'true',
  ...ProjectSourceCoverageFields,
})
type ProjectSource = typeof ProjectSource.infer

/** GET …/sources response. */
const ProjectSourceListResponse = type({
  '+': 'reject',
  sources: ProjectSourceMetadata.array(),
})
type ProjectSourceListResponse = typeof ProjectSourceListResponse.infer

/** GET detail / POST / PATCH body envelope. */
const ProjectSourceDetail = type({ '+': 'reject', source: ProjectSource })
type ProjectSourceDetail = typeof ProjectSourceDetail.infer

/**
 * POST body: text/file keep client-side text; PDF sends base64 bytes; URL is
 * fetched in the sidecar. PDF may set `replaceSourceId` to update a row in
 * place (same id). No separate fileName field.
 */
const ProjectSourceCreateBody = type({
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
  })
type ProjectSourceCreateBody = typeof ProjectSourceCreateBody.infer

/**
 * PATCH: rename only, or full replace (kind + name + text) for text/file.
 * PDF replace uses POST create with `replaceSourceId` + preview confirm;
 * URL content refresh uses POST …/refresh (preserves learner rename).
 */
const ProjectSourcePatchBody = type({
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
  })
type ProjectSourcePatchBody = typeof ProjectSourcePatchBody.infer

/**
 * Partial PDF import preview: extracted passages + unreadable pages. Confirm
 * with {@link ProjectSourceConfirmBody} before create or in-place replace.
 */
const ProjectSourcePartialPreview = type({
  '+': 'reject',
  previewId: SourceId,
  name: NonBlankString,
  passages: ProjectSourcePassage.array(),
  unreadablePages: PageNumber.array(),
})
type ProjectSourcePartialPreview = typeof ProjectSourcePartialPreview.infer

/**
 * POST …/sources/preview body: consume a pending partial PDF preview.
 * Optional `replaceSourceId` updates that row in place instead of creating.
 */
const ProjectSourceConfirmBody = type({
  '+': 'reject',
  previewId: SourceId,
  'replaceSourceId?': SourceId,
})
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
