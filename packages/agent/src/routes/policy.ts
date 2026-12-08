import { arktypeValidator } from '@hono/arktype-validator'
import {
  ChatIdParams,
  NoteScopeBody,
  ProjectIdParams,
  TeachingDialId,
  TeachingNote,
} from '@moko/agent-contract'
import {
  PolicyOverrideBody,
  PolicyOverrideQuery,
  TagChangeResult,
  TagMergeBody,
  TagRenameBody,
  TeachingPolicyView,
} from '@moko/agent-contract/teaching-policy'
import type { LearningStore, PolicyScope } from '@moko/learning'
import type { Context } from 'hono'

import {
  ChatNoteParams,
  checked,
  factory,
  failOnInvalid,
  normalizeJsonBody,
  undoNoteHandlers,
} from './shared.js'

const ChatDialParams = ChatIdParams.merge({ dial: TeachingDialId })
const ProjectDialParams = ProjectIdParams.merge({ dial: TeachingDialId })

type ScopeOf = (c: Context) => PolicyScope | undefined

function createPolicyHandlers(learning: LearningStore) {
  const chatScope: ScopeOf = (c) => learning.policy.scopeForChat(c.req.param('chatId') ?? '')
  const projectScope: ScopeOf = (c) => {
    const scope: PolicyScope = { kind: 'project', id: c.req.param('projectId') ?? '' }
    return learning.policy.hasScope(scope) ? scope : undefined
  }

  const notFound = (c: Context) => c.json({ error: 'unknown policy scope' }, 404)

  const viewOf = (scope: PolicyScope) =>
    checked(TeachingPolicyView, {
      ...learning.policy.view(scope),
      ...learning.generation.summary(scope),
    })

  function handlersFor<
    P extends typeof ChatIdParams | typeof ProjectIdParams,
    D extends typeof ChatDialParams | typeof ProjectDialParams,
  >(Params: P, DialParams: D, scopeOf: ScopeOf) {
    return {
      read: factory.createHandlers(arktypeValidator('param', Params, failOnInvalid), (c) => {
        const scope = scopeOf(c)
        return scope === undefined ? notFound(c) : c.json(viewOf(scope), 200)
      }),
      setOverride: factory.createHandlers(
        arktypeValidator('param', Params, failOnInvalid),
        normalizeJsonBody,
        arktypeValidator('json', PolicyOverrideBody, failOnInvalid),
        (c) => {
          const scope = scopeOf(c)
          if (scope === undefined) return notFound(c)
          const body = c.req.valid('json')
          const result = learning.policy.setOverride(scope, body)
          if (!result.ok) return c.json({ error: result.error }, 400)
          return c.json(viewOf(scope), 200)
        },
      ),
      removeOverride: factory.createHandlers(
        arktypeValidator('param', DialParams, failOnInvalid),
        arktypeValidator('query', PolicyOverrideQuery, failOnInvalid),
        (c) => {
          const scope = scopeOf(c)
          if (scope === undefined) return notFound(c)
          const { dial } = c.req.valid('param') as { dial: TeachingDialId }
          const { tag } = c.req.valid('query')
          const result = learning.policy.removeOverride(scope, {
            dial,
            ...(tag !== undefined ? { tag } : {}),
          })
          if (!result.ok) return c.json({ error: result.error }, 400)
          return c.json(viewOf(scope), 200)
        },
      ),
      renameTag: factory.createHandlers(
        arktypeValidator('param', Params, failOnInvalid),
        normalizeJsonBody,
        arktypeValidator('json', TagRenameBody, failOnInvalid),
        (c) => {
          const scope = scopeOf(c)
          if (scope === undefined) return notFound(c)
          const { from, to } = c.req.valid('json')
          const result = learning.policy.renameTag(scope, from, to)
          if (!result.ok) return c.json({ error: result.error }, result.status)
          return c.json(
            checked(TagChangeResult, { policy: viewOf(scope), conflicts: result.conflicts }),
            200,
          )
        },
      ),
      mergeTags: factory.createHandlers(
        arktypeValidator('param', Params, failOnInvalid),
        normalizeJsonBody,
        arktypeValidator('json', TagMergeBody, failOnInvalid),
        (c) => {
          const scope = scopeOf(c)
          if (scope === undefined) return notFound(c)
          const { from, into } = c.req.valid('json')
          const result = learning.policy.mergeTags(scope, from, into)
          if (!result.ok) return c.json({ error: result.error }, result.status)
          return c.json(
            checked(TagChangeResult, { policy: viewOf(scope), conflicts: result.conflicts }),
            200,
          )
        },
      ),
    }
  }

  return {
    chat: handlersFor(ChatIdParams, ChatDialParams, chatScope),
    project: handlersFor(ProjectIdParams, ProjectDialParams, projectScope),
    undoNote: undoNoteHandlers(TeachingNote, 'note', learning.notes.undo),
    chooseNoteScope: factory.createHandlers(
      arktypeValidator('param', ChatNoteParams, failOnInvalid),
      normalizeJsonBody,
      arktypeValidator('json', NoteScopeBody, failOnInvalid),
      (c) => {
        const { chatId, noteId } = c.req.valid('param')
        const result = learning.notes.chooseScope(chatId, noteId, c.req.valid('json').scope)
        if (!result.ok) return c.json({ error: result.error }, result.status)
        return c.json(checked(TeachingNote, result.note), 200)
      },
    ),
  }
}

export { createPolicyHandlers }
