import { AdaptationNote } from '@moko/agent-contract'
import type { LearningStore } from '@moko/learning'

import { undoNoteHandlers } from './shared.js'

function createAdaptationHandlers(learning: LearningStore) {
  return {
    undo: undoNoteHandlers(AdaptationNote, 'adaptation', learning.adaptation.undo),
  }
}

export { createAdaptationHandlers }
