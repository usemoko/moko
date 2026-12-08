import { TeachingConstitutionSummary } from '@moko/agent-contract'
import { TEACHING_CONSTITUTION_SUMMARY } from '@moko/learning/tutor-constitution'

import { checked, factory } from './shared.js'

function createTeachingHandlers() {
  return {
    constitution: factory.createHandlers((c) =>
      c.json(checked(TeachingConstitutionSummary, TEACHING_CONSTITUTION_SUMMARY)),
    ),
  }
}

export { createTeachingHandlers }
