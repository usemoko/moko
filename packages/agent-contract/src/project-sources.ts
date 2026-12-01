import { type } from 'arktype'

/**
 * Shared arktype contract for Project sources HTTP (#94).
 * Browser-safe: arktype only. Import via `@moko/agent-contract/project-sources`.
 *
 * Detail `passages[].text` reassemble with `passages.map((p) => p.text).join('')`
 * (separators live on adjacent passages; no extra glue).
 */
import { NonBlankString, ProjectId } from './index.js'

/** Source public id (UUID). */
const SourceId = type('string.uuid')
type SourceId = typeof SourceId.infer

/** Path params naming one source under a Project. */
const ProjectSourceParams = type({ projectId: ProjectId, sourceId: SourceId })
type ProjectSourceParams = typeof ProjectSourceParams.infer

/** Stored source kind: pasted text or a once-read file import. */
const ProjectSourceKind = type("'text' | 'file'")
type ProjectSourceKind = typeof ProjectSourceKind.infer

/**
 * Selected file basename only: no path separators; extension .txt / .md /
 * .markdown (case-insensitive). Used when kind is `file`.
 */
const FileSourceName = NonBlankString.narrow((value, ctx) => {
  if (/[/\\]/.test(value)) {
    return ctx.reject({ expected: 'a basename without path separators', actual: value })
  }
  if (!/\.(txt|md|markdown)$/i.test(value)) {
    return ctx.reject({
      expected: 'a .txt, .md, or .markdown basename',
      actual: value,
    })
  }
  return true
})

/** List-row metadata (no passages). */
const ProjectSourceMetadata = type({
  '+': 'reject',
  id: SourceId,
  name: NonBlankString,
  kind: ProjectSourceKind,
})
type ProjectSourceMetadata = typeof ProjectSourceMetadata.infer

/** One ordered passage of source text. */
const ProjectSourcePassage = type({ '+': 'reject', text: 'string' })
type ProjectSourcePassage = typeof ProjectSourcePassage.infer

/** Full source record returned by GET detail / POST / PATCH. */
const ProjectSource = type({
  '+': 'reject',
  id: SourceId,
  name: NonBlankString,
  kind: ProjectSourceKind,
  passages: ProjectSourcePassage.array(),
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
 * POST body: kind + display name (basename for files) + full text read once
 * at the client. No separate fileName field.
 */
const ProjectSourceCreateBody = type({
  '+': 'reject',
  kind: "'text'",
  name: NonBlankString,
  text: NonBlankString,
}).or({
  '+': 'reject',
  kind: "'file'",
  name: FileSourceName,
  text: NonBlankString,
})
type ProjectSourceCreateBody = typeof ProjectSourceCreateBody.infer

/**
 * PATCH: rename only, or full replace (kind + name + text). Replace may keep
 * the existing name for paste or a new selected basename for file.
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

export {
  FileSourceName,
  ProjectSource,
  ProjectSourceCreateBody,
  ProjectSourceDetail,
  ProjectSourceKind,
  ProjectSourceListResponse,
  ProjectSourceMetadata,
  ProjectSourceParams,
  ProjectSourcePassage,
  ProjectSourcePatchBody,
  SourceId,
}
