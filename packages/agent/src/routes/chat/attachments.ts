import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import type { ChatAttachmentUpload, ChatMessage, MessageAttachment } from '@moko/agent-contract'
import type { LearningStore } from '@moko/learning'

import { decodePdfBase64, extractPdfPassages, PdfLimitError } from '../project-sources.js'

const SAVE_ATTACHMENT = 'save_attachment_as_source'

type AttachmentFailure = { status: 413 | 422; error: string }

async function resolveAttachment(
  upload: ChatAttachmentUpload,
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
): Promise<MessageAttachment[] | AttachmentFailure> {
  const resolved = await Promise.all(uploads.map(resolveAttachment))
  const failure = resolved.find((entry): entry is AttachmentFailure => 'status' in entry)
  if (failure !== undefined) return failure
  return resolved as MessageAttachment[]
}

function userContent(message: Extract<ChatMessage, { role: 'user' }>): string {
  const attachments = message.attachments ?? []
  if (attachments.length === 0) return message.text
  const files = attachments.map(
    (attachment) => `<attachment name="${attachment.name}">\n${attachment.text}\n</attachment>`,
  )
  return [...files, message.text].filter((part) => part.trim() !== '').join('\n\n')
}

function result(text: string, isError = false): AgentToolResult {
  return {
    content: [{ type: 'text', text }],
    details: {},
    ...(isError ? { isError: true } : {}),
  }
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
  attachments: MessageAttachment[],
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

export { attachmentGuidance, resolveAttachments, saveAttachmentTool, userContent }
