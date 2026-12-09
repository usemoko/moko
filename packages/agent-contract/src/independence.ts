import { type } from 'arktype'

const Count = type('number.integer >= 0')

const IndependenceCounts = type({
  '+': 'reject',
  independent: Count,
  assisted: Count,
  revealed: Count,
})
type IndependenceCounts = typeof IndependenceCounts.infer

const IndependenceTag = type({
  '+': 'reject',
  tag: 'string',
  counts: IndependenceCounts,
})
type IndependenceTag = typeof IndependenceTag.infer

const ProjectIndependence = type({
  '+': 'reject',
  total: IndependenceCounts,
  byTag: IndependenceTag.array(),
  untagged: IndependenceCounts,
})
type ProjectIndependence = typeof ProjectIndependence.infer

const ProjectIndependenceResponse = type({
  '+': 'reject',
  independence: ProjectIndependence,
})
type ProjectIndependenceResponse = typeof ProjectIndependenceResponse.infer

export { IndependenceCounts, IndependenceTag, ProjectIndependence, ProjectIndependenceResponse }
