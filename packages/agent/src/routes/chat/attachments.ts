import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import type { ChatAttachmentUpload, ChatMessage, MessageAttachment } from '@moko/agent-contract'
import type { CodeAttachment, LearningStore } from '@moko/learning'
import { structuredPatch } from 'diff'

import { decodePdfBase64, extractPdfPassages, PdfLimitError } from '../project-sources.js'

const SAVE_ATTACHMENT = 'save_attachment_as_source'

type AttachmentFailure = { status: 413 | 422; error: string }

async function resolveAttachment(
  upload: Exclude<ChatAttachmentUpload, { kind: 'code' }>,
): Promise<MessageAttachment | AttachmentFailure> {
  if (upload.kind === 'text') {
    return { name: upload.name, kind: 'text', text: upload.text }
  }
  try {
    const extraction = await extractPdfPassages(decodePdfBase64(upload.dataBase64))
    const text = extraction.passages.map((passage) => passage.text).join('\n\n')
    if (text.trim() === '') {
      return { status: 422, error: `No text could be read from ${upload.name}` }
    }
    return { name: upload.name, kind: 'pdf', text }
  } catch (error) {
    if (error instanceof PdfLimitError) return { status: 413, error: error.message }
    return { status: 422, error: `Could not read ${upload.name}` }
  }
}

async function resolveAttachments(
  uploads: readonly ChatAttachmentUpload[],
  reserve: () => { codeVersionId: string; version: number },
): Promise<MessageAttachment[] | AttachmentFailure> {
  let offset = 0
  const resolved = await Promise.all(
    uploads.map((upload) => {
      if (upload.kind !== 'code') return resolveAttachment(upload)
      const { codeVersionId, version } = reserve()
      return { ...upload, codeVersionId, version: version + offset++ }
    }),
  )
  const failure = resolved.find((entry): entry is AttachmentFailure => 'status' in entry)
  if (failure !== undefined) return failure
  return resolved as MessageAttachment[]
}

function numberedLines(text: string): string {
  const lines = text.replace(/\n$/, '').split('\n')
  const width = String(lines.length).length
  return lines.map((line, index) => `${String(index + 1).padStart(width)} | ${line}`).join('\n')
}

function codeDiff(previous: CodeAttachment, current: CodeAttachment): string {
  const patch = structuredPatch('', '', previous.text, current.text, '', '', { context: 2 })
  const hunks = patch.hunks.map((hunk) =>
    [
      `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`,
      ...hunk.lines,
    ].join('\n'),
  )
  const body = hunks.length === 0 ? '(no changes)' : hunks.join('\n')
  return `<code_diff from="${previous.version}" to="${current.version}">\n${body}\n</code_diff>`
}

function renderAttachment(attachment: MessageAttachment, previous?: CodeAttachment): string {
  if (attachment.kind !== 'code') {
    return `<attachment name="${attachment.name}">\n${attachment.text}\n</attachment>`
  }
  const version = `<code_version version="${attachment.version}" language="${attachment.language}" name="${attachment.name}">\n${numberedLines(attachment.text)}\n</code_version>`
  return previous === undefined ? version : `${version}\n\n${codeDiff(previous, attachment)}`
}

function userContents(history: readonly ChatMessage[]): (string | undefined)[] {
  let previous: CodeAttachment | undefined
  return history.map((message) => {
    if (message.role !== 'user') return undefined
    const parts = (message.attachments ?? []).map((attachment) => {
      const rendered = renderAttachment(attachment, previous)
      if (attachment.kind === 'code') previous = attachment
      return rendered
    })
    return [...parts, message.text].filter((part) => part.trim() !== '').join('\n\n')
  })
}

function result(text: string, isError = false): AgentToolResult {
  return {
    content: [{ type: 'text', text }],
    details: {},
    ...(isError ? { isError: true } : {}),
  }
}

function sourceCandidates(attachments: readonly MessageAttachment[]) {
  return attachments.filter(
    (attachment): attachment is Exclude<MessageAttachment, CodeAttachment> =>
      attachment.kind !== 'code',
  )
}

function attachmentGuidance(attachments: readonly MessageAttachment[]): string {
  const names = attachments.map((attachment) => `"${attachment.name}"`).join(', ')
  return [
    '## Attached files',
    `The learner attached ${names} to this message. Read them as part of their message.`,
    `If an attachment is reference material they will want to learn from again in this Project (notes, a paper, documentation, a book chapter), call ${SAVE_ATTACHMENT} with its name so it is kept as a Project source. Leave one-off material (an error log, code to debug, a single question) as an attachment. Do not mention this decision in your reply.`,
  ].join('\n\n')
}

function saveAttachmentTool(
  learning: LearningStore,
  projectId: string,
  attachments: Exclude<MessageAttachment, CodeAttachment>[],
): AgentTool {
  return {
    name: SAVE_ATTACHMENT,
    label: 'Save an attachment as a Project source',
    description:
      'Keep one of the files the learner attached to this message as a source in their Project, so it can be cited in later chats.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: { name: { type: 'string' } },
      required: ['name'],
    },
    execute: async (_id, params) => {
      const name =
        params !== null && typeof params === 'object' && 'name' in params ? String(params.name) : ''
      const attachment = attachments.find((candidate) => candidate.name === name)
      if (attachment === undefined) return result(`No attachment is named ${name}.`, true)
      if (attachment.sourceId !== undefined) return result('Already saved.')
      if (attachment.text.trim() === '') return result('That attachment has no text.', true)
      const detail = learning.sources.create(projectId, {
        kind: 'file',
        name: attachment.name,
        text: attachment.text,
      })
      if (detail === undefined) return result('The Project no longer exists.', true)
      attachment.sourceId = detail.source.id
      return result('Saved as a Project source. Now answer the learner.')
    },
  }
}

export {
  attachmentGuidance,
  resolveAttachments,
  saveAttachmentTool,
  sourceCandidates,
  userContents,
}
