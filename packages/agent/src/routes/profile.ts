import { arktypeValidator } from '@hono/arktype-validator'
import {
  LearnerProfile,
  ProfileEntry,
  ProfileEntryCreate,
  ProfileEntryParams,
  ProfileEntryUpdate,
  ProfileNoteParams,
  ProfileSettingsUpdate,
} from '@moko/agent-contract/learner-profile'
import type { LearningStore } from '@moko/learning'

import { checked, factory, failOnInvalid, noContent, normalizeJsonBody } from './shared.js'

function createProfileHandlers(learning: LearningStore) {
  const { profile } = learning
  const unknownEntry = (entryId: string) => ({ error: `unknown profile entry: ${entryId}` })

  return {
    read: factory.createHandlers((c) => c.json(checked(LearnerProfile, profile.read()))),

    settings: factory.createHandlers(
      normalizeJsonBody,
      arktypeValidator('json', ProfileSettingsUpdate, failOnInvalid),
      (c) => c.json(checked(LearnerProfile, profile.setPaused(c.req.valid('json').paused))),
    ),

    create: factory.createHandlers(
      normalizeJsonBody,
      arktypeValidator('json', ProfileEntryCreate, failOnInvalid),
      (c) => {
        const result = profile.create(c.req.valid('json'))
        if (!result.ok) return c.json({ error: result.error }, 400)
        return c.json(checked(ProfileEntry, result.entry), 201)
      },
    ),

    update: factory.createHandlers(
      arktypeValidator('param', ProfileEntryParams, failOnInvalid),
      normalizeJsonBody,
      arktypeValidator('json', ProfileEntryUpdate, failOnInvalid),
      (c) => {
        const { entryId } = c.req.valid('param')
        const result = profile.update(entryId, c.req.valid('json'))
        if (result === undefined) return c.json(unknownEntry(entryId), 404)
        if (!result.ok) return c.json({ error: result.error }, 400)
        return c.json(checked(ProfileEntry, result.entry))
      },
    ),

    delete: factory.createHandlers(
      arktypeValidator('param', ProfileEntryParams, failOnInvalid),
      (c) => {
        const { entryId } = c.req.valid('param')
        if (!profile.remove(entryId)) return c.json(unknownEntry(entryId), 404)
        return noContent()
      },
    ),

    confirm: factory.createHandlers(
      arktypeValidator('param', ProfileEntryParams, failOnInvalid),
      (c) => {
        const { entryId } = c.req.valid('param')
        const entry = profile.reconfirm(entryId)
        if (entry === undefined) return c.json(unknownEntry(entryId), 404)
        return c.json(checked(ProfileEntry, entry))
      },
    ),

    dismiss: factory.createHandlers(
      arktypeValidator('param', ProfileEntryParams, failOnInvalid),
      (c) => {
        const { entryId } = c.req.valid('param')
        const dismissed = profile.dismiss(entryId)
        if (dismissed === 'not-observed') {
          return c.json({ error: 'Only Observed entries can be dismissed.' }, 409)
        }
        if (!dismissed) return c.json(unknownEntry(entryId), 404)
        return noContent()
      },
    ),

    unmerge: factory.createHandlers(
      arktypeValidator('param', ProfileEntryParams, failOnInvalid),
      (c) => {
        const { entryId } = c.req.valid('param')
        if (!profile.unmerge(entryId)) return c.json(unknownEntry(entryId), 404)
        return c.json(checked(LearnerProfile, profile.read()))
      },
    ),

    undoNote: factory.createHandlers(
      arktypeValidator('param', ProfileNoteParams, failOnInvalid),
      (c) => {
        const { noteId } = c.req.valid('param')
        if (!profile.undoNote(noteId)) {
          return c.json({ error: `unknown or already undone note: ${noteId}` }, 404)
        }
        return c.json(checked(LearnerProfile, profile.read()))
      },
    ),
  }
}

export { createProfileHandlers }
