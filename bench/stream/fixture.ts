const CHAT_ID = '550e8400-e29b-41d4-a716-4466554400be'
const CREATED_AT = 1_700_000_000_000
const ATTRIBUTION = { provider: 'anthropic', account: 'bench-account', model: 'bench-model' }

type BenchMessage =
  | { role: 'user'; text: string; createdAt: number }
  | {
      role: 'assistant'
      text: string
      createdAt: number
      provider: string
      account: string
      model: string
    }

const fence = '```'

function proseReply(index: number): string {
  return [
    `### Step ${index}: what the loop invariant buys you`,
    '',
    `The invariant says every element left of \`i\` is already in place, so step ${index} only has to look right.`,
    '',
    '- **Base case:** the empty prefix is trivially sorted.',
    '- **Maintenance:** swapping the minimum into `i` keeps the prefix sorted.',
    '- **Termination:** when `i = n`, the whole array is the prefix.',
    '',
    '| Pass | Comparisons | Swaps |',
    '| ---- | ----------- | ----- |',
    `| ${index} | ${index * 3} | 1 |`,
    '',
    'See [the earlier example](https://example.com/sorting) for a trace.',
  ].join('\n')
}

function codeReply(index: number): string {
  const language = index % 2 === 0 ? 'python' : 'typescript'
  const body =
    language === 'python'
      ? [
          'def selection_sort(items):',
          '    for i in range(len(items)):',
          '        smallest = min(range(i, len(items)), key=items.__getitem__)',
          '        items[i], items[smallest] = items[smallest], items[i]',
          '    return items',
        ]
      : [
          'function selectionSort(items: number[]): number[] {',
          '  for (let i = 0; i < items.length; i++) {',
          '    let smallest = i',
          '    for (let j = i + 1; j < items.length; j++) if (items[j] < items[smallest]) smallest = j',
          '    ;[items[i], items[smallest]] = [items[smallest], items[i]]',
          '  }',
          '  return items',
          '}',
        ]
  return [
    `Here is version ${index} of the sort, written so each pass is visible:`,
    '',
    `${fence}${language}`,
    ...body,
    fence,
    '',
    'Run it on `[3, 1, 2]` and print `items` after every pass.',
  ].join('\n')
}

function mathReply(index: number): string {
  return [
    `The comparison count for input size $n$ is the same on every input (attempt ${index}):`,
    '',
    '$$',
    String.raw`C(n) = \sum_{i=0}^{n-1} (n - 1 - i) = \frac{n(n-1)}{2}`,
    '$$',
    '',
    String.raw`So the sort is $\Theta(n^2)$ even when the input is already sorted.`,
  ].join('\n')
}

const REPLIES = [proseReply, codeReply, mathReply]

function buildHistory(messageCount = 50): BenchMessage[] {
  const messages: BenchMessage[] = []
  for (let index = 0; index < messageCount; index++) {
    const turn = Math.floor(index / 2)
    const createdAt = CREATED_AT + index * 1000
    if (index % 2 === 0) {
      messages.push({
        role: 'user',
        text: `Question ${turn}: why does selection sort still need a pass over the sorted prefix?`,
        createdAt,
      })
    } else {
      const reply = REPLIES[turn % REPLIES.length] ?? proseReply
      messages.push({ role: 'assistant', text: reply(turn), createdAt, ...ATTRIBUTION })
    }
  }
  return messages
}

function buildStreamReply(): string {
  return [
    'Good question. The pass over the prefix is not needed; the scan only covers the suffix.',
    '',
    '1. Each pass picks the minimum of the **unsorted** suffix.',
    '2. The swap moves it to the boundary.',
    '3. The boundary advances by one.',
    '',
    `${fence}python`,
    'def selection_sort(items):',
    '    n = len(items)',
    '    for i in range(n):',
    '        smallest = i',
    '        for j in range(i + 1, n):',
    '            if items[j] < items[smallest]:',
    '                smallest = j',
    '        items[i], items[smallest] = items[smallest], items[i]',
    '    return items',
    fence,
    '',
    'The total work is',
    '',
    '$$',
    String.raw`\sum_{i=0}^{n-1} (n - 1 - i) = \frac{n(n-1)}{2}`,
    '$$',
    '',
    'which is why the prefix never needs a second look. Try it on a reversed list next.',
  ].join('\n')
}

function splitDeltas(text: string, count: number): string[] {
  const deltas: string[] = []
  for (let index = 0; index < count; index++) {
    const start = Math.floor((text.length * index) / count)
    const end = Math.floor((text.length * (index + 1)) / count)
    deltas.push(text.slice(start, end))
  }
  return deltas.filter((delta) => delta.length > 0)
}

export { ATTRIBUTION, buildHistory, buildStreamReply, CHAT_ID, CREATED_AT, splitDeltas }
export type { BenchMessage }
