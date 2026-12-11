import { structuredPatch } from 'diff'

interface CodeHunk {
  oldStart: number
  oldLines: number
  newStart: number
  newLines: number
  lines: string[]
}

function codeLines(text: string): string[] {
  return text.replace(/\n$/u, '').split('\n')
}

function codeHunks(previous: string, current: string, context: number): CodeHunk[] {
  return structuredPatch('', '', previous, current, '', '', { context }).hunks
}

function changedRange(
  previous: string,
  current: string,
): (fromLine: number, toLine: number) => boolean {
  const removed = new Set<number>()
  const insertedBefore = new Set<number>()
  for (const hunk of codeHunks(previous, current, 0)) {
    let line = hunk.oldStart
    for (const entry of hunk.lines) {
      if (entry.startsWith('+')) {
        insertedBefore.add(line)
        continue
      }
      if (entry.startsWith('-')) removed.add(line)
      line += 1
    }
  }
  return (fromLine, toLine) => {
    for (let line = fromLine; line <= toLine; line += 1) {
      if (removed.has(line) || (line > fromLine && insertedBefore.has(line))) return true
    }
    return false
  }
}

export { changedRange, codeHunks, codeLines }
