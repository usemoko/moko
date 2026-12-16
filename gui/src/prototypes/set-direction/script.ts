export type Turn =
  | { kind: 'tutor'; text: string }
  | { kind: 'learner'; text: string }
  | { kind: 'practice'; n: number; prompt: string; result: string; outcome: 'solved' | 'partial' }
  | { kind: 'check'; code: string; predicted: string; actual: string }
  | { kind: 'search'; text: string; sources: string[] }
  | { kind: 'proposal' }

export const PROJECT = {
  title: 'Python',
  goal: 'learn python',
  refinedGoal: 'Move into data engineering by building batch pipelines in PySpark',
  flatPath: [
    'Write small scripts with functions and modules',
    'Read and transform CSV and JSON files',
    'Use classes where they make code clearer',
  ],
}

export const SCRIPT: Turn[] = [
  {
    kind: 'tutor',
    text: "Before I suggest anything, three quick ones. What's this for? What have you already done with Python? Anything fixed, like a deadline or a stack you have to use? Say skip to any of them.",
  },
  {
    kind: 'learner',
    text: "I want to move into data engineering. I've used pandas at work for about a year but never Spark. I get maybe 5 hours a week.",
  },
  {
    kind: 'tutor',
    text: "You've already solved two grouping problems on your own in this Project, so I'll skip the basics. First, one pitched at your pandas level, but without pandas.",
  },
  {
    kind: 'practice',
    n: 1,
    prompt:
      'Given a list of order dicts, return the 3 customers with the highest total spend. No pandas.',
    result: 'Solved on your own · 4 of 4 tests pass',
    outcome: 'solved',
  },
  {
    kind: 'tutor',
    text: 'That was comfortable, so the next one goes harder. Predict the output first.',
  },
  {
    kind: 'check',
    code: 'rows = (r * 2 for r in range(3))\nprint(sum(rows), sum(rows))',
    predicted: '6 6',
    actual: '6 0',
  },
  {
    kind: 'practice',
    n: 2,
    prompt:
      'Write a generator that reads a large CSV in chunks of n rows without loading it whole.',
    result: 'Partial · reads all rows into a list before chunking',
    outcome: 'partial',
  },
  {
    kind: 'tutor',
    text: "That's your edge: lazy evaluation and streaming. It's also exactly what Spark is built on, so it's a good place to start. Checking current sources before I suggest milestones.",
  },
  {
    kind: 'search',
    text: 'Checked 5 sources',
    sources: ['PySpark 4.3 docs', 'Python docs: itertools', 'Spark: Structured APIs guide'],
  },
  { kind: 'proposal' },
]

export interface Step {
  kind: 'Practice' | 'Read' | 'Build' | 'Design'
  text: string
}

export interface Milestone {
  id: string
  outcome: string
  requires: string[]
  source?: string
  steps?: Step[]
}

export const MILESTONES: Milestone[] = [
  {
    id: 'm1',
    outcome: 'Stream and transform data lazily with generators and itertools',
    requires: [],
    source: 'Python docs: itertools',
    steps: [
      { kind: 'Practice', text: 'Chain generators to filter and reshape rows' },
      { kind: 'Read', text: 'How itertools.groupby expects sorted input' },
      { kind: 'Build', text: 'Stage 1 of 2: a chunked CSV reader with tests' },
      { kind: 'Build', text: 'Stage 2 of 2: aggregate per chunk, merge at the end' },
    ],
  },
  {
    id: 'm2',
    outcome: 'Explain how Spark splits work across partitions and stages',
    requires: ['m1'],
    source: 'Spark: Structured APIs guide',
  },
  {
    id: 'm4',
    outcome: 'Model tables for a warehouse with a star schema',
    requires: ['m1'],
  },
  {
    id: 'm3',
    outcome: 'Write PySpark DataFrame transforms with joins and windows',
    requires: ['m2'],
    source: 'PySpark 4.3 docs',
  },
  {
    id: 'm5',
    outcome: 'Build a small batch pipeline from raw files to modelled tables',
    requires: ['m3', 'm4'],
  },
]

export const PROFILE_OFFERS = [
  'Used pandas at work for about a year',
  'Aiming at data engineering',
  'About 5 hours a week',
]
