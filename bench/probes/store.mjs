import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'

import { median, REPO, run, tempDir } from '../lib.mjs'

const LEARNING_DIST = join(REPO, 'packages', 'learning', 'dist')
const PROJECTS = 30
const CHATS = 300
const MESSAGES = 20_000
const PASSAGES = 3000
const QUERIES = [
  'how does gradient descent update the weights during backpropagation',
  'what is the difference between a stack and a queue',
  'explain recursion with a base case example',
  'why does my binary search loop forever',
]

function random(seed) {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function vocabulary(next) {
  const topical = QUERIES.flatMap((query) => query.split(' ')).filter((word) => word.length > 3)
  const common = ['the', 'a', 'of', 'and', 'to', 'in', 'is', 'that', 'it', 'for', 'with', 'as']
  const made = Array.from({ length: 4000 }, () =>
    Array.from({ length: 3 + Math.floor(next() * 8) }, () =>
      String.fromCharCode(97 + Math.floor(next() * 26)),
    ).join(''),
  )
  return { topical, common, made }
}

function prose(next, words, length) {
  const parts = []
  let size = 0
  while (size < length) {
    const roll = next()
    const pool = roll < 0.35 ? words.common : roll < 0.37 ? words.topical : words.made
    const word = pool[Math.floor(next() ** 2 * pool.length)]
    parts.push(roll > 0.97 ? `${word}.` : word)
    size += word.length + 1
  }
  return parts.join(' ')
}

function seed(learning, dbPath) {
  const next = random(42)
  const words = vocabulary(next)
  const projects = Array.from({ length: PROJECTS }, (_, index) =>
    learning.createProject({
      title: `Project ${index}`,
      goal: prose(next, words, 80),
      path: [prose(next, words, 40), prose(next, words, 40)],
      nextStep: prose(next, words, 40),
    }),
  )
  for (const project of projects.slice(0, 10)) {
    learning.proposePath(project.id, {
      path: [prose(next, words, 40)],
      nextStep: prose(next, words, 30),
      reason: prose(next, words, 60),
    })
  }
  const chats = Array.from({ length: CHATS }, (_, index) =>
    learning.createChat(index % 5 === 0 ? undefined : projects[index % PROJECTS].id),
  )
  const db = new DatabaseSync(dbPath)
  db.exec('PRAGMA busy_timeout = 5000')
  const insert = db.prepare(
    `INSERT INTO messages (chat_id, role, text, created_at, provider, account, model)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
  const start = Date.now() - MESSAGES * 60_000
  db.exec('BEGIN')
  for (let index = 0; index < MESSAGES; index++) {
    const chat = chats[Math.floor(next() ** 1.5 * CHATS)]
    const user = index % 2 === 0
    insert.run(
      chat.id,
      user ? 'user' : 'assistant',
      prose(next, words, user ? 120 : 900),
      start + index * 60_000,
      user ? null : 'anthropic',
      user ? null : 'default',
      user ? null : 'model',
    )
  }
  db.exec('COMMIT')
  const busiest = db
    .prepare('SELECT chat_id FROM messages GROUP BY chat_id ORDER BY COUNT(*) DESC LIMIT 20')
    .all()
    .map((row) => row.chat_id)
  db.close()
  const grounded = projects[1]
  learning.sources.createImported(grounded.id, {
    kind: 'pdf',
    name: 'Textbook.pdf',
    passages: Array.from({ length: PASSAGES }, (_, index) => ({
      text: prose(next, words, 400 + Math.floor(next() * 600)),
      page: Math.floor(index / 15) + 1,
    })),
  })
  return { grounded: grounded.id, chats: busiest }
}

function timeMedian(runs, fn) {
  fn()
  const samples = []
  for (let index = 0; index < runs; index++) {
    const started = performance.now()
    fn()
    samples.push(performance.now() - started)
  }
  return median(samples)
}

async function store({ runs }) {
  await run('pnpm', ['--filter', '@moko/learning', 'build'], { cwd: REPO })
  const { createLearningStore } = await import(pathToFileURL(join(LEARNING_DIST, 'index.js')).href)
  const { selectGroundingExcerpts } = await import(
    pathToFileURL(join(LEARNING_DIST, 'grounding.js')).href
  )
  const dbPath = join(tempDir('store'), 'learning.db')
  const seeding = performance.now()
  const learning = createLearningStore(dbPath)
  const fixture = seed(learning, dbPath)
  const seedMs = performance.now() - seeding
  const samples = Math.max(runs, 15)

  const ground = (query) => {
    const passages = learning.sources.passages(fixture.grounded)
    const excludeIds = new Set(learning.withheldSolutionPassageIds(fixture.grounded))
    return selectGroundingExcerpts(passages, query, undefined, { excludeIds })
  }
  let turn = 0
  const metrics = [
    ['store.list-chats', () => learning.listChats()],
    ['store.list-projects', () => learning.listProjects()],
    ['store.read-chat', () => learning.readChat(fixture.chats[turn++ % fixture.chats.length])],
    ['store.grounding', () => ground(QUERIES[turn++ % QUERIES.length])],
  ].map(([id, fn]) => ({ id, value: timeMedian(samples, fn), unit: 'ms', kind: 'time' }))

  const picks = QUERIES.map((query) =>
    ground(query)
      .map((passage) => passage.id)
      .join(','),
  )
  const fingerprint = createHash('sha256').update(picks.join('|')).digest('hex').slice(0, 12)
  learning.close()
  return {
    metrics,
    params: { projects: PROJECTS, chats: CHATS, messages: MESSAGES, passages: PASSAGES },
    notes: [
      `median of ${samples}; ${PROJECTS} projects, ${CHATS} chats, ${MESSAGES} messages, ${PASSAGES} passages`,
      `seeded in ${Math.round(seedMs)} ms`,
      `grounding picks ${fingerprint}`,
    ],
  }
}

export { store }
