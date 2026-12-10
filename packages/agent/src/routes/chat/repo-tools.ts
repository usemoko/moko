import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'

import { RepoAccessError } from '../../repo/reader.js'
import type { RepoReader } from '../../repo/reader.js'

const LIST_REPO_FILES = 'list_repo_files'
const READ_REPO_FILE = 'read_repo_file'
const SEARCH_REPO = 'search_repo'
const REPO_TOOL_NAMES: ReadonlySet<string> = new Set([LIST_REPO_FILES, READ_REPO_FILE, SEARCH_REPO])
const MAX_REPO_ROUNDS = 8
const ERR_REPO_ARGS = 'Invalid tool arguments.'
const ERR_REPO_FAILED = 'The project folder could not be read.'

function isRepoTool(name: string): boolean {
  return REPO_TOOL_NAMES.has(name)
}

function repoResult(text: string, isError = false): AgentToolResult {
  return {
    content: [{ type: 'text', text }],
    details: {},
    ...(isError ? { isError: true } : {}),
  }
}

function stringParam(params: unknown, key: string): string | undefined {
  if (params === null || typeof params !== 'object' || !(key in params)) return undefined
  const record: Record<string, unknown> = { ...params }
  const value = record[key]
  return typeof value === 'string' ? value : undefined
}

async function guarded(run: () => Promise<string>): Promise<AgentToolResult> {
  try {
    return repoResult(await run())
  } catch (error) {
    if (error instanceof RepoAccessError) return repoResult(error.message, true)
    return repoResult(ERR_REPO_FAILED, true)
  }
}

function listTool(reader: RepoReader): AgentTool {
  return {
    name: LIST_REPO_FILES,
    label: 'List project files',
    description:
      'List text files in the learner project folder, recursively, relative to its root. Optionally pass dir to list one subfolder. Read-only.',
    parameters: {
      type: 'object',
      additionalProperties: true,
      properties: { dir: { type: 'string' } },
    },
    execute: async (_id, params) =>
      guarded(async () => {
        const listing = await reader.list(stringParam(params, 'dir'))
        const body = listing.files.length > 0 ? listing.files.join('\n') : '(no files)'
        return listing.truncated ? `${body}\n(list truncated; pass dir to narrow)` : body
      }),
  }
}

function readTool(reader: RepoReader): AgentTool {
  return {
    name: READ_REPO_FILE,
    label: 'Read project file',
    description:
      'Read one text file from the learner project folder by its path relative to the root. Large files are cut off. Read-only.',
    parameters: {
      type: 'object',
      additionalProperties: true,
      properties: { path: { type: 'string' } },
      required: ['path'],
    },
    execute: async (_id, params) => {
      const path = stringParam(params, 'path')
      if (path === undefined || path.trim() === '') return repoResult(ERR_REPO_ARGS, true)
      return guarded(async () => {
        const file = await reader.read(path)
        return file.truncated ? `${file.text}\n(file truncated)` : file.text
      })
    },
  }
}

function searchTool(reader: RepoReader): AgentTool {
  return {
    name: SEARCH_REPO,
    label: 'Search project',
    description:
      'Search text files in the learner project folder for a case-insensitive literal string. Returns path:line: text matches. Optionally pass dir to search one subfolder. Read-only.',
    parameters: {
      type: 'object',
      additionalProperties: true,
      properties: { query: { type: 'string' }, dir: { type: 'string' } },
      required: ['query'],
    },
    execute: async (_id, params) => {
      const query = stringParam(params, 'query')
      if (query === undefined || query.trim() === '') return repoResult(ERR_REPO_ARGS, true)
      return guarded(async () => {
        const result = await reader.search(query, stringParam(params, 'dir'))
        const body =
          result.hits.length > 0
            ? result.hits.map((hit) => `${hit.path}:${hit.line}: ${hit.text}`).join('\n')
            : '(no matches)'
        return result.truncated ? `${body}\n(matches truncated)` : body
      })
    },
  }
}

function repoTools(reader: RepoReader): AgentTool[] {
  return [listTool(reader), readTool(reader), searchTool(reader)]
}

export { isRepoTool, MAX_REPO_ROUNDS, REPO_TOOL_NAMES, repoTools }
