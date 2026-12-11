import type { ChatAttachmentUpload } from '@moko/agent-contract'

import { fileToBase64 } from '../sources/api'

const MAX_TEXT_BYTES = 512 * 1024
const MAX_PDF_BYTES = 20 * 1024 * 1024
export const attachmentAccept = '.pdf,.txt,.md,.markdown,.csv,.json,.html,.xml,.yaml,.yml,text/*'

function isPdf(file: File): boolean {
  return file.type === 'application/pdf' || /\.pdf$/iu.test(file.name)
}

function isText(file: File): boolean {
  return (
    file.type.startsWith('text/') || /\.(?:txt|md|markdown|csv|json|xml|ya?ml)$/iu.test(file.name)
  )
}

async function readAttachment(file: File): Promise<ChatAttachmentUpload> {
  if (isPdf(file)) {
    if (file.size > MAX_PDF_BYTES) throw new Error(`${file.name} is larger than 20 MB.`)
    return { name: file.name, kind: 'pdf', dataBase64: await fileToBase64(file) }
  }
  if (!isText(file)) throw new Error(`${file.name} isn’t a PDF or text file.`)
  if (file.size > MAX_TEXT_BYTES) throw new Error(`${file.name} is larger than 512 KB.`)
  return { name: file.name, kind: 'text', text: await file.text() }
}

export async function readAttachments(files: File[]): Promise<ChatAttachmentUpload[]> {
  return Promise.all(files.map(readAttachment))
}
