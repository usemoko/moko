import { type } from 'arktype'

import { lazy } from './lazy.js'

const TEACHING_DIAL_LEVELS = {
  guidance: ['worked_example', 'completion', 'guided_problem', 'independent_problem'],
  sequence: ['explain_first', 'predict_then_explain', 'attempt_first'],
  hint_start: ['worked_step', 'method', 'nudge'],
  questioning: ['high', 'medium', 'low', 'none'],
  depth: ['stepwise', 'standard', 'brief'],
} as const

type TeachingDialId = keyof typeof TEACHING_DIAL_LEVELS
type TeachingDialLevelOf<D extends TeachingDialId> = (typeof TEACHING_DIAL_LEVELS)[D][number]
type TeachingDialLevel = TeachingDialLevelOf<TeachingDialId>

const TEACHING_DIAL_IDS = Object.keys(TEACHING_DIAL_LEVELS) as TeachingDialId[]

const TeachingDialId = lazy(() => type.enumerated(...TEACHING_DIAL_IDS))

const TeachingDialLevel = lazy(() =>
  type.enumerated(
    ...TEACHING_DIAL_IDS.flatMap((dial): TeachingDialLevel[] => [...TEACHING_DIAL_LEVELS[dial]]),
  ),
)

function dialSetting<D extends TeachingDialId>(dial: D) {
  return type({
    '+': 'reject',
    dial: type.unit(dial),
    level: type.enumerated(...(TEACHING_DIAL_LEVELS[dial] as readonly TeachingDialLevelOf<D>[])),
  })
}

const TeachingDialSetting = lazy(() =>
  dialSetting('guidance')
    .or(dialSetting('sequence'))
    .or(dialSetting('hint_start'))
    .or(dialSetting('questioning'))
    .or(dialSetting('depth')),
)
type TeachingDialSetting = typeof TeachingDialSetting.infer

export {
  TEACHING_DIAL_IDS,
  TEACHING_DIAL_LEVELS,
  TeachingDialId,
  TeachingDialLevel,
  TeachingDialSetting,
}
export type { TeachingDialLevelOf }
