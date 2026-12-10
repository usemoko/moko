import { randomUUID } from 'node:crypto'

import { fillSkeleton, readSkeletonFills } from '@moko/agent-contract/practice-format'
import { createLearningStore } from '@moko/learning'
import type { LearningStore } from '@moko/learning'
import { deriveFormat, formatGuidance } from '@moko/learning/practice-format'
import type { FormatAttempt } from '@moko/learning/practice-format'
import { describe, expect, it } from 'vite-plus/test'

import { createLearningRunState, toolsForMode } from '../src/routes/chat/learning-tools'
import { checkProposedFormat } from '../src/routes/chat/practice-format-tool'

const ATTRIBUTION = { provider: 'anthropic', account: 'a@example.com', model: 'claude-x' }
const SOLUTION = 'const n = Number(input)\nconst doubled = n * 2\nconsole.log(doubled)'
const LINES = SOLUTION.split('\n')

const solvedParsons: FormatAttempt = {
  format: 'parsons',
  help: 'independent',
  outcome: 'solved',
}

describe('deriveFormat (ADR 0014)', () => {
  it('maps D1 rungs to the ladder', () => {
    expect(deriveFormat('worked_example', [])).toBe('worked_example')
    expect(deriveFormat('completion', [])).toBe('parsons')
    expect(deriveFormat('guided_problem', [])).toBe('blank')
    expect(deriveFormat('independent_problem', [solvedParsons])).toBe('blank')
  })

  it('moves the middle step on Parsons solved independently and back on a struggling completion', () => {
    expect(deriveFormat('completion', [solvedParsons])).toBe('completion')
    expect(deriveFormat('completion', [{ ...solvedParsons, help: 'assisted' }])).toBe('parsons')
    const completion: FormatAttempt = {
      format: 'completion',
      help: 'independent',
      outcome: 'solved',
    }
    expect(deriveFormat('completion', [solvedParsons, completion])).toBe('completion')
    expect(deriveFormat('completion', [solvedParsons, { ...completion, outcome: 'not_yet' }])).toBe(
      'parsons',
    )
  })

  it('restarts the middle step after a worked-example or blank attempt', () => {
    const blank: FormatAttempt = { format: 'blank', help: 'independent', outcome: 'solved' }
    expect(deriveFormat('completion', [solvedParsons, blank])).toBe('parsons')
  })
})

describe('completion skeletons', () => {
  it('reads fills back from assembled source', () => {
    const skeleton = 'const doubled = ___ * 2\nconsole.log(___)'
    const filled = fillSkeleton(skeleton, ['n', 'doubled'])
    expect(filled).toBe('const doubled = n * 2\nconsole.log(doubled)')
    expect(readSkeletonFills(skeleton, filled)).toEqual(['n', 'doubled'])
    expect(readSkeletonFills(skeleton, 'other')).toBeUndefined()
  })
})

describe('checkProposedFormat', () => {
  const plan = { byTag: { loops: 'parsons' as const }, fallback: 'blank' as const }

  it('requires the derived format for the chosen tags', () => {
    expect(checkProposedFormat(plan, ['loops'], undefined, SOLUTION)).toMatchObject({ ok: false })
    expect(checkProposedFormat(plan, ['new'], undefined, SOLUTION)).toEqual({
      ok: true,
      format: undefined,
    })
  })

  it('shuffles Parsons lines that rebuild the solution', () => {
    const result = checkProposedFormat(plan, ['loops'], { kind: 'parsons', lines: LINES }, SOLUTION)
    expect(result.ok).toBe(true)
    if (!result.ok || result.format?.kind !== 'parsons') throw new Error('expected parsons')
    expect([...result.format.lines].sort()).toEqual([...LINES].sort())
    expect(result.format.lines).not.toEqual(LINES)
    expect(
      checkProposedFormat(plan, ['loops'], { kind: 'parsons', lines: ['x', 'y'] }, SOLUTION).ok,
    ).toBe(false)
  })

  it('accepts a completion skeleton only when the solution fills it', () => {
    const completionPlan = { byTag: {}, fallback: 'completion' as const }
    const good = 'const n = Number(input)\nconst doubled = ___\nconsole.log(doubled)'
    expect(
      checkProposedFormat(completionPlan, [], { kind: 'completion', skeleton: good }, SOLUTION).ok,
    ).toBe(true)
    expect(
      checkProposedFormat(
        completionPlan,
        [],
        { kind: 'completion', skeleton: 'nope ___' },
        SOLUTION,
      ).ok,
    ).toBe(false)
    expect(
      checkProposedFormat(completionPlan, [], { kind: 'completion', skeleton: SOLUTION }, SOLUTION)
        .ok,
    ).toBe(false)
  })

  it('rejects a worked example that repeats the prepared solution', () => {
    const workedPlan = { byTag: {}, fallback: 'worked_example' as const }
    const example = { statement: 'Triple it', solution: SOLUTION }
    expect(
      checkProposedFormat(workedPlan, [], { kind: 'worked_example', example }, SOLUTION).ok,
    ).toBe(false)
    expect(
      checkProposedFormat(
        workedPlan,
        [],
        { kind: 'worked_example', example: { statement: 'Triple it', solution: 'n * 3' } },
        SOLUTION,
      ).ok,
    ).toBe(true)
  })
})

function seedTagged(learning: LearningStore, chatId: string, format?: 'parsons') {
  const problemId = randomUUID()
  expect(
    learning.commitTurn(chatId, 'Give me a problem', { ...ATTRIBUTION, text: 'Here.' }, [
      {
        kind: 'problem',
        id: problemId,
        statement: 'Double it',
        solution: SOLUTION,
        tags: ['doubling'],
        ...(format !== undefined ? { format: { kind: 'parsons', lines: LINES } } : {}),
      },
    ]),
  ).toBe(true)
  return problemId
}

describe('format plan over the learning store', () => {
  it('derives the format from the tag D1 level and stored attempts', () => {
    const learning = createLearningStore(':memory:')
    const chatId = learning.createChat().id
    seedTagged(learning, chatId)
    learning.practiceAction(chatId, learning.readPractice(chatId)!.id, { action: 'skip' })
    learning.policy.setOverride(
      { kind: 'chat', id: chatId },
      { dial: 'guidance', level: 'completion', tag: 'doubling' },
    )
    expect(learning.formatPlan(chatId).byTag['doubling']).toBe('parsons')

    const problemId = seedTagged(learning, chatId, 'parsons')
    const problem = learning.readPractice(chatId)!
    expect(problem.format).toEqual({ kind: 'parsons', lines: LINES })
    const attempt = learning.practiceAction(chatId, problemId, {
      action: 'submit',
      response: SOLUTION,
    })!.attempt!
    expect(
      learning.commitTurn(chatId, 'Feedback', { ...ATTRIBUTION, text: 'ok' }, [
        { kind: 'feedback', attemptId: attempt.id, text: 'Good.', outcome: 'solved' },
      ]),
    ).toBe(true)
    const plan = learning.formatPlan(chatId)
    expect(plan.byTag['doubling']).toBe('completion')
    expect(formatGuidance(plan)).toContain('doubling: completion problem')
  })

  it('rejects a practice proposal in the wrong format', async () => {
    const state = createLearningRunState('problem')
    state.formatPlan = { byTag: {}, fallback: 'parsons' }
    const tool = toolsForMode(state).find((entry) => entry.name === 'propose_practice_problem')!
    const result = await tool.execute('id', { statement: 'Double it', solution: SOLUTION })
    expect(result).toMatchObject({ isError: true })
    const ok = await tool.execute('id', {
      statement: 'Double it',
      solution: SOLUTION,
      format: { kind: 'parsons', lines: LINES },
    })
    expect(ok).not.toMatchObject({ isError: true })
    expect(state.effects[0]).toMatchObject({ kind: 'problem', format: { kind: 'parsons' } })
  })
})
