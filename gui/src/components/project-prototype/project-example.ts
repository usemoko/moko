const diagnosis = 'Diagnose stale reads across replicated systems'
const mitigation = 'Choose a mitigation that preserves read-your-writes'
const incident =
  'After writing v2, the client read v2 from replica A and then v1 from replica B. Replication lag on B was 240 ms.'
const standalone = 'Why did the replica return stale data?'

const attempts = [
  {
    title: 'Diagnose replica lag',
    label: 'Assisted attempt',
    problem: 'The leader acknowledged v2. Why could replica B still return v1?',
    response: 'B had not applied the write yet, even though the leader acknowledged it.',
    help: 'Hint: Compare when the leader acknowledges a write with when the replica applies it.',
    feedback: 'That explains why this replica returned an earlier version.',
  },
  {
    title: 'Read from alternating replicas',
    label: 'Independent attempt',
    problem:
      'A client sees v2 on replica A and then v1 on replica B. Why can the version go backward?',
    response:
      'The replicas have applied different versions. The second read went to the replica still on v1.',
    help: 'No hint or solution viewed before submitting.',
    feedback: 'You identified both the routing change and the difference in applied versions.',
  },
  {
    title: 'Compare read guarantees',
    label: 'Independent attempt',
    problem:
      'Does sticking to replica B guarantee that you can read a write the leader just acknowledged?',
    response: 'Yes. Staying on one replica means my reads cannot go backward.',
    help: 'No hint or solution viewed before submitting.',
    feedback:
      'A read can stay on one replica and never see your write while that replica is behind.',
  },
]

interface Source {
  title: string
  kind: string
  text: string
}

interface Project {
  id: number
  title: string
  goal: string
  path: string
  proposal: string | null
  includedChat: string | null
  example: boolean
  chats: string[]
  sources: Source[]
}

function suggestedPath(goal: string) {
  if (goal === diagnosis)
    return 'Trace the write and reads\nCompare replica routing\nTry a fresh incident'
  if (goal === mitigation)
    return 'Compare read guarantees\nMatch each guarantee to a mitigation\nTest the mitigation on a fresh incident'
  return 'Start with a concrete case\nExplain what happened\nTry a similar case independently'
}

const example: Project = {
  id: 0,
  title: 'Stale reads',
  goal: diagnosis,
  path: suggestedPath(diagnosis),
  proposal: null,
  includedChat: null,
  example: true,
  chats: attempts.map((attempt) => attempt.title),
  sources: [
    {
      title: 'Replica lag incident',
      kind: 'Scanned PDF · page 2',
      text: 'Replica B was 240 ms behind the leader during the write burst.',
    },
    {
      title: 'Session guarantees',
      kind: 'Public webpage · saved copy',
      text: 'Read-your-writes requires a read to observe the effects of the client’s own earlier writes.',
    },
  ],
}

const desktopExamples: Project[] = [
  example,
  {
    id: 1,
    title: 'Bread troubleshooting',
    goal: 'Distinguish overproofing from underbaking',
    path: 'Inspect the crumb\nCompare proofing cues\nChange one variable in the next bake',
    proposal: null,
    includedChat: null,
    example: false,
    chats: ['Why did the loaf collapse?', 'Read the crumb', 'Compare proofing times'],
    sources: [
      {
        title: 'Saturday bake notes',
        kind: 'Pasted text',
        text: 'The loaf rose quickly in a warm kitchen and flattened when scored. The crumb was fully set after cooling.',
      },
    ],
  },
  {
    id: 2,
    title: 'Postgres query plans',
    goal: 'Explain why a query chooses a sequential scan',
    path: 'Read EXPLAIN output\nCheck row estimates\nTry a more selective filter',
    proposal: null,
    includedChat: null,
    example: false,
    chats: ['Read an EXPLAIN plan', 'Compare scan costs'],
    sources: [],
  },
]

const desktopChatExcerpts: Record<string, string> = {
  'Why did the loaf collapse?':
    'A loaf can collapse after overproofing weakens its structure, or because the crumb has not set. Check when it collapsed and what the cooled crumb looks like.',
  'Read the crumb':
    'A fully set crumb with a collapsed shape points away from underbaking. Compare it with a loaf that still feels gummy after cooling.',
  'Compare proofing times':
    'Keep the recipe and temperature fixed, then compare the dough over two proofing times. That makes the effect of proofing easier to isolate.',
  'Read an EXPLAIN plan':
    'Read the indented nodes from the leaves up. Compare each node’s estimated row count with its actual row count before blaming the scan type.',
  'Compare scan costs':
    'A sequential scan can be cheaper when a query needs most of the table. An index helps most when the filter rules out many rows.',
}

export {
  attempts,
  desktopChatExcerpts,
  desktopExamples,
  diagnosis,
  example,
  incident,
  mitigation,
  standalone,
  suggestedPath,
}
export type { Project, Source }
