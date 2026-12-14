import { type } from 'arktype'

import { lazy } from './lazy.js'

const Count = lazy(() => type('number.integer >= 0'))

const IndependenceCounts = lazy(() =>
  type({
    '+': 'reject',
    independent: Count,
    assisted: Count,
    revealed: Count,
  }),
)
type IndependenceCounts = typeof IndependenceCounts.infer

const IndependenceTag = lazy(() =>
  type({
    '+': 'reject',
    tag: 'string',
    counts: IndependenceCounts,
  }),
)
type IndependenceTag = typeof IndependenceTag.infer

const ProjectIndependence = lazy(() =>
  type({
    '+': 'reject',
    total: IndependenceCounts,
    byTag: IndependenceTag.array(),
    untagged: IndependenceCounts,
  }),
)
type ProjectIndependence = typeof ProjectIndependence.infer

const ProjectIndependenceResponse = lazy(() =>
  type({
    '+': 'reject',
    independence: ProjectIndependence,
  }),
)
type ProjectIndependenceResponse = typeof ProjectIndependenceResponse.infer

export { IndependenceCounts, IndependenceTag, ProjectIndependence, ProjectIndependenceResponse }
