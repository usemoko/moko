import assert from 'node:assert/strict'
import test from 'node:test'

import {
  changeProgress,
  completionReason,
  initialProgress,
  isLocked,
  pageById,
  visit,
} from './model.ts'

test('locked Topics remain readable but visits and writes leave Progress untouched', () => {
  const progress = initialProgress()
  const cdn = pageById('cdn')
  assert.equal(isLocked(cdn, progress), true)
  assert.deepEqual(visit(cdn, progress), progress)
  assert.deepEqual(changeProgress(cdn, progress), progress)
})

test('completion unlocks the next sibling; undo re-locks it without erasing saved Progress', () => {
  const caching = pageById('caching')
  const cdn = pageById('cdn')
  let progress = changeProgress(caching, initialProgress())
  assert.equal(isLocked(cdn, progress), false)
  progress = changeProgress(cdn, progress)
  progress = changeProgress(caching, progress)
  assert.equal(isLocked(cdn, progress), true)
  assert.equal(progress.cdn, 'completed')
  assert.deepEqual(changeProgress(cdn, progress), progress)
})

test('section visits have no Progress; completed Topic visits do not reset Progress', () => {
  const progress = initialProgress()
  assert.deepEqual(visit(pageById('foundations'), progress), progress)
  assert.deepEqual(visit(pageById('request-response'), progress), progress)
  assert.equal(visit(pageById('sql'), progress).sql, 'in progress')
})

test('a parent Completion rule requires its children; children do not auto-complete the parent', () => {
  const database = pageById('databases')
  let progress = initialProgress()
  assert.match(completionReason(database, progress), /2 remaining/)
  assert.deepEqual(changeProgress(database, progress), progress)
  progress = changeProgress(pageById('sql'), progress)
  progress = changeProgress(pageById('document'), progress)
  assert.equal(progress.databases, undefined)
  assert.equal(completionReason(database, progress), '')
  assert.equal(changeProgress(database, progress).databases, 'completed')
})
