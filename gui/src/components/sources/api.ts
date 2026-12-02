import type {
  ProjectSource,
  ProjectSourceCreateBody,
  ProjectSourceMetadata,
  ProjectSourcePartialPreview,
  ProjectSourcePatchBody,
} from '@moko/agent-contract/project-sources'
import {
  ProjectSourceDetail,
  ProjectSourceListResponse,
  ProjectSourcePartialPreview as ProjectSourcePartialPreviewSchema,
} from '@moko/agent-contract/project-sources'

import { agentClient, ensureOk, sidecarError } from '../../lib/agent-client'

export type CreateResult =
  | { kind: 'source'; source: ProjectSource }
  | { kind: 'preview'; preview: ProjectSourcePartialPreview }

export type PdfSourceBody = Extract<ProjectSourceCreateBody, { kind: 'pdf' }>

export const SOURCE_FILE_ACCEPT = '.txt,.md,.markdown,.pdf,text/plain,text/markdown,application/pdf'

const routes = agentClient.projects[':projectId'].sources

export function metaOf(source: ProjectSource): ProjectSourceMetadata {
  const { id, name, kind, originUrl, fetchedAt, unreadablePages } = source
  return {
    id,
    name,
    kind,
    ...(originUrl === undefined ? {} : { originUrl }),
    ...(fetchedAt === undefined ? {} : { fetchedAt }),
    ...(unreadablePages === undefined ? {} : { unreadablePages }),
  }
}

export function upsertSource(
  list: ProjectSourceMetadata[],
  source: ProjectSource,
): ProjectSourceMetadata[] {
  const row = metaOf(source)
  const index = list.findIndex((item) => item.id === row.id)
  if (index < 0) {
    return [...list, row]
  }
  return list.map((item, i) => (i === index ? row : item))
}

export function isPartialPreview(value: unknown): value is ProjectSourcePartialPreview {
  return !!value && typeof value === 'object' && 'previewId' in value && !('source' in value)
}

export async function listSources(projectId: string): Promise<ProjectSourceMetadata[]> {
  const response = await routes.$get({ param: { projectId } })
  if (response.status !== 200) throw await sidecarError(response)
  return ProjectSourceListResponse.assert(await response.json()).sources
}

export async function getSource(projectId: string, sourceId: string): Promise<ProjectSource> {
  const response = await routes[':sourceId'].$get({
    param: { projectId, sourceId },
  })
  if (response.status !== 200) throw await sidecarError(response)
  return ProjectSourceDetail.assert(await response.json()).source
}

export function decodeSourceOrPreview(status: number, json: unknown): CreateResult {
  if (status === 201) {
    return { kind: 'source', source: ProjectSourceDetail.assert(json).source }
  }
  if (status === 200 && isPartialPreview(json)) {
    return {
      kind: 'preview',
      preview: ProjectSourcePartialPreviewSchema.assert(json),
    }
  }
  if (status === 200) {
    return { kind: 'source', source: ProjectSourceDetail.assert(json).source }
  }
  throw new Error(`unexpected source response: ${status}`)
}

export async function createSource(
  projectId: string,
  body: ProjectSourceCreateBody,
): Promise<CreateResult> {
  const response = await routes.$post({ param: { projectId }, json: body })
  if (response.status !== 200 && response.status !== 201) {
    throw await sidecarError(response)
  }
  return decodeSourceOrPreview(response.status, await response.json())
}

export async function patchSource(
  projectId: string,
  sourceId: string,
  body: ProjectSourcePatchBody,
): Promise<ProjectSource> {
  const response = await routes[':sourceId'].$patch({
    param: { projectId, sourceId },
    json: body,
  })
  if (response.status !== 200) throw await sidecarError(response)
  return ProjectSourceDetail.assert(await response.json()).source
}

export async function confirmPreview(
  projectId: string,
  previewId: string,
  replaceSourceId?: string,
): Promise<ProjectSource> {
  const response = await routes.preview.$post({
    param: { projectId },
    json: replaceSourceId === undefined ? { previewId } : { previewId, replaceSourceId },
  })
  if (response.status !== 200 && response.status !== 201) {
    throw await sidecarError(response)
  }
  return ProjectSourceDetail.assert(await response.json()).source
}

export async function discardPreview(projectId: string, previewId: string): Promise<void> {
  await ensureOk(routes.preview[':previewId'].$delete({ param: { projectId, previewId } }))
}

export async function refreshUrlSource(
  projectId: string,
  sourceId: string,
): Promise<ProjectSource> {
  const response = await routes[':sourceId'].refresh.$post({
    param: { projectId, sourceId },
  })
  if (response.status !== 200) throw await sidecarError(response)
  return ProjectSourceDetail.assert(await response.json()).source
}

export async function removeSource(projectId: string, sourceId: string): Promise<void> {
  await ensureOk(routes[':sourceId'].$delete({ param: { projectId, sourceId } }))
}

export async function fileToBase64(file: File): Promise<string> {
  const buffer = await file.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!)
  }
  return btoa(binary)
}
