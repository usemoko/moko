import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { createChat, jsonError, sseResponse } from './chat/helpers'
import { createProjectChat } from './grounded-turns-harness'
import { postJson } from './helpers'
import {
  expectAtMostOneGenerationCallPerScope,
  expectNoGenerationCall,
  requestsDuring,
} from './teaching/gates'
import {
  backgroundTick,
  dialOf,
  editGoal,
  generationProvider,
  generationText,
  grantReuse,
  isGeneration,
  proposal,
  reuseScope,
  scopeByTitle,
  seedAttempt,
  settledPolicy,
  textTurn,
} from './teaching/generation'
import { chatMessages, postTurn, teachingHarness } from './teaching/helpers'
import { effectiveLevels, getPolicy, setOverride } from './teaching/policy'
import { addStated, entryByText, readProfile, replyWithNote, send } from './teaching/profile'

const generationScope = scopeByTitle({
  'Raft again': 'project:raft',
  'Fresh topic': 'project:fresh',
})

const cleanups: (() => Promise<void>)[] = []

afterEach(async () => {
  vi.unstubAllGlobals()
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

async function harness() {
  const h = await teachingHarness()
  cleanups.push(h.cleanup)
  return h
}

describe('policy generation on Reused attempts (#141)', () => {
  it('generates once when consent makes Reused attempts available and writes a generated layer', async () => {
    const provider = generationProvider()
    const { app, learning } = await harness()
    const scope = await reuseScope(app, learning, [
      { statement: 'Explain Raft log replication order', outcome: 'partial', help: 'assisted' },
    ])
    const [partial] = scope.attemptIds
    provider.generate(() =>
      proposal([
        { dial: 'depth', level: 'standard', citedIds: [partial!], reason: 'A partial attempt.' },
      ]),
    )

    await grantReuse(app, scope)
    const view = await settledPolicy(app, scope.scopePath, (v) => v.generation !== undefined)

    expect(provider.generationRequests()).toHaveLength(1)
    const sent = generationText(provider.generationRequests()[0]!)
    expect(sent).toContain('Raft log replication')
    expect(sent).toContain('Explain Raft log replication order')
    expect(sent).toContain(partial)
    expect(dialOf(view, 'depth')).toMatchObject({
      level: 'standard',
      source: 'generated',
      citedIds: [partial],
    })
    expect(view.generation).toMatchObject({
      snapshotId: view.snapshotId,
      analysis: 'The learner has related prior work.',
      reasons: [
        {
          dial: 'depth',
          tag: null,
          level: 'standard',
          citedIds: [partial],
          reason: 'A partial attempt.',
        },
      ],
    })
  })
})

describe('generation bounds (#141)', () => {
  it('drops each out-of-bounds value one by one and keeps the rest', async () => {
    const provider = generationProvider()
    const { app, learning } = await harness()
    const scope = await reuseScope(app, learning, [
      { statement: 'Raft log replication order', outcome: 'partial', help: 'assisted' },
      { statement: 'Raft log replication commit', outcome: 'solved', help: 'independent' },
      { statement: 'Raft log replication retry', outcome: 'solved', help: 'independent' },
      { statement: 'Raft log replication gaps', outcome: 'solved', help: 'assisted' },
    ])
    const [partial, solvedA, solvedB, assistedSolved] = scope.attemptIds as [
      string,
      string,
      string,
      string,
    ]
    const locked = await setOverride(app, scope.scopePath, { dial: 'depth', level: 'stepwise' })
    expect(locked.status).toBe(200)
    provider.generate(() =>
      proposal([
        { dial: 'guidance', level: 'guided_problem', citedIds: [partial] },
        { dial: 'guidance', level: 'completion', citedIds: [partial] },
        { dial: 'hint_start', level: 'nudge', citedIds: [solvedA] },
        { dial: 'hint_start', level: 'nudge', citedIds: [solvedA, assistedSolved] },
        { dial: 'sequence', level: 'predict_then_explain', citedIds: [solvedA, solvedB] },
        { dial: 'questioning', level: 'none', citedIds: [solvedA, solvedB] },
        { dial: 'questioning', level: 'medium', citedIds: [solvedA] },
        { dial: 'questioning', level: 'medium', citedIds: ['not-an-input'] },
        { dial: 'depth', level: 'standard', citedIds: [partial] },
        { dial: 'pace', level: 'fast', citedIds: [partial] },
        { dial: 'hint_start', level: 'worked_step', citedIds: [partial], tag: 'raft' },
      ]),
    )

    await grantReuse(app, scope)
    const view = await settledPolicy(app, scope.scopePath, (v) => v.generation !== undefined)

    expect(view.generation!.reasons.map(({ dial, level }) => `${dial}=${level}`)).toEqual([
      'guidance=guided_problem',
      'sequence=predict_then_explain',
    ])
    expect(effectiveLevels(view)).toEqual({
      guidance: 'guided_problem',
      sequence: 'predict_then_explain',
      hint_start: 'method',
      questioning: 'low',
      depth: 'stepwise',
    })
    expect(dialOf(view, 'depth')).toMatchObject({ source: 'learner', locked: true })
    expect(dialOf(view, 'guidance').tags).toEqual([])
  })

  it('caps prior knowledge at 8 attempts and sends the locked dials', async () => {
    const provider = generationProvider()
    const { app, learning } = await harness()
    const scope = await reuseScope(
      app,
      learning,
      Array.from({ length: 10 }, (_, index) => ({
        statement: `Raft log replication case ${index}`,
        outcome: 'partial' as const,
      })),
    )
    await setOverride(app, scope.scopePath, { dial: 'hint_start', level: 'nudge' })
    provider.generate(() => proposal([]))

    await grantReuse(app, scope)
    await settledPolicy(app, scope.scopePath, (v) => v.generationFailedAt !== undefined)

    const sent = generationText(provider.generationRequests()[0]!)
    expect(scope.attemptIds.filter((id) => sent.includes(id))).toHaveLength(8)
    expect(sent).toMatch(/Locked dials[^\n]*hint_start/)
  })
})

describe('generation failure (#141)', () => {
  it('keeps the current version, logs the failure on the scope and does not retry', async () => {
    const provider = generationProvider()
    const { app, learning } = await harness()
    const scope = await reuseScope(app, learning, [
      { statement: 'Raft log replication order', outcome: 'partial' },
    ])
    const before = (await getPolicy(app, scope.scopePath)).body
    provider.generate(() => jsonError(400, 'invalid_request_error', 'generation rejected'))

    await grantReuse(app, scope)
    const view = await settledPolicy(
      app,
      scope.scopePath,
      (v) => v.generationFailedAt !== undefined,
    )

    expect(view.snapshotId).toBe(before.snapshotId)
    expect(view.generation).toBeUndefined()
    expect(effectiveLevels(view)).toEqual(effectiveLevels(before))
    const later = await requestsDuring(provider.api, async () => {
      expect(await textTurn(app, provider, scope.chatId)).toContain('done')
      await textTurn(app, provider, scope.chatId)
      await backgroundTick()
    })
    expectNoGenerationCall(later, generationScope)
    expect(provider.generationRequests()).toHaveLength(1)
  })

  it('treats a proposal with nothing valid left as a failure', async () => {
    const provider = generationProvider()
    const { app, learning } = await harness()
    const scope = await reuseScope(app, learning, [
      { statement: 'Raft log replication order', outcome: 'solved', help: 'independent' },
    ])
    const before = (await getPolicy(app, scope.scopePath)).body
    provider.generate(() =>
      proposal([{ dial: 'guidance', level: 'worked_example', citedIds: scope.attemptIds }]),
    )

    await grantReuse(app, scope)
    const view = await settledPolicy(
      app,
      scope.scopePath,
      (v) => v.generationFailedAt !== undefined,
    )
    expect(view.snapshotId).toBe(before.snapshotId)
    expect(view.generation).toBeUndefined()
  })
})

describe('turns never wait on generation (#141)', () => {
  it('completes a turn with one teaching call while generation is still running', async () => {
    const provider = generationProvider()
    const { app, learning } = await harness()
    const scope = await reuseScope(app, learning, [
      { statement: 'Raft log replication order', outcome: 'partial' },
    ])
    let release: (response: Response) => void = () => {}
    provider.generate(
      () =>
        new Promise<Response>((resolve) => {
          release = resolve
        }),
    )

    await grantReuse(app, scope)
    await vi.waitFor(() => expect(provider.generationRequests()).toHaveLength(1))
    const turnRequests = await requestsDuring(provider.api, () =>
      textTurn(app, provider, scope.chatId),
    )
    expect(turnRequests.filter((request) => !isGeneration(request))).toHaveLength(1)
    expect((await getPolicy(app, scope.scopePath)).body.generation).toBeUndefined()

    release(proposal([{ dial: 'depth', level: 'standard', citedIds: scope.attemptIds }]))
    const view = await settledPolicy(app, scope.scopePath, (v) => v.generation !== undefined)
    expect(dialOf(view, 'depth').level).toBe('standard')
    expect(provider.generationRequests()).toHaveLength(1)
  })
})

describe('generation reruns (#141)', () => {
  it('reruns on a goal edit, replacing only the generated layer and allowing tag deltas', async () => {
    const provider = generationProvider()
    const { app, learning } = await harness()
    const scope = await reuseScope(app, learning, [
      { statement: 'Raft log replication order', outcome: 'partial' },
    ])
    const [partial] = scope.attemptIds as [string]
    seedAttempt(learning, scope.chatId, {
      statement: 'Ship a log entry',
      outcome: 'partial',
      tags: ['log-replication'],
    })
    provider.generate(() =>
      proposal([
        { dial: 'guidance', level: 'guided_problem', citedIds: [partial] },
        { dial: 'depth', level: 'standard', citedIds: [partial] },
      ]),
    )
    await grantReuse(app, scope)
    await settledPolicy(app, scope.scopePath, (v) => v.generation !== undefined)
    await setOverride(app, scope.scopePath, { dial: 'depth', level: 'stepwise' })

    const firstRun = provider.generationRequests()[0]!
    expect(generationText(firstRun)).toContain('first generation')
    provider.generate(() =>
      proposal([
        { dial: 'hint_start', level: 'worked_step', citedIds: [partial], tag: 'log-replication' },
        { dial: 'depth', level: 'standard', citedIds: [partial] },
      ]),
    )
    const edited = await requestsDuring(provider.api, async () => {
      await editGoal(app, scope.projectId, 'Raft log replication under partitions')
      await vi.waitFor(() => expect(provider.generationRequests()).toHaveLength(2))
      await backgroundTick()
    })
    expectAtMostOneGenerationCallPerScope(edited, generationScope)
    const view = await settledPolicy(app, scope.scopePath, (v) => v.generation?.trigger === 'goal')

    expect(generationText(provider.generationRequests()[1]!)).toContain('log-replication')
    expect(effectiveLevels(view)).toEqual({
      guidance: 'independent_problem',
      sequence: 'explain_first',
      hint_start: 'method',
      questioning: 'low',
      depth: 'stepwise',
    })
    expect(dialOf(view, 'depth')).toMatchObject({ source: 'learner' })
    expect(dialOf(view, 'hint_start').tags).toEqual([
      expect.objectContaining({
        tag: 'log-replication',
        level: 'worked_step',
        source: 'generated',
      }),
    ])
    expect(view.generation!.reasons).toEqual([
      expect.objectContaining({ dial: 'hint_start', tag: 'log-replication' }),
    ])
  })

  it('does not rerun when the goal is unchanged or nothing is citable', async () => {
    const provider = generationProvider()
    const { app } = await harness()
    const empty = await createProjectChat(app, { title: 'Fresh topic', goal: 'Learn quorums' })
    const requests = await requestsDuring(provider.api, async () => {
      await editGoal(app, empty.projectId, 'Learn quorum reads')
      await textTurn(app, provider, empty.chatId, 'Explain quorums')
      const standalone = await createChat(app)
      await textTurn(app, provider, standalone.id, 'Explain quorums')
      await backgroundTick()
    })
    expectNoGenerationCall(requests, generationScope)
  })

  it('reruns once when new Reused attempts become available, and not on later turns', async () => {
    const provider = generationProvider()
    const { app, learning } = await harness()
    const scope = await reuseScope(app, learning, [
      { statement: 'Raft log replication order', outcome: 'partial' },
    ])
    provider.generate(() =>
      proposal([{ dial: 'depth', level: 'standard', citedIds: scope.attemptIds }]),
    )
    await grantReuse(app, scope)
    await settledPolicy(app, scope.scopePath, (v) => v.generation !== undefined)

    const quiet = await requestsDuring(provider.api, async () => {
      await textTurn(app, provider, scope.chatId)
      await textTurn(app, provider, scope.chatId)
      await backgroundTick()
    })
    expectNoGenerationCall(quiet, generationScope)

    const fresh = seedAttempt(learning, scope.originChatId, {
      statement: 'Raft log replication with a lagging follower',
      outcome: 'not_yet',
    })
    const rerun = await requestsDuring(provider.api, async () => {
      await textTurn(app, provider, scope.chatId)
      await textTurn(app, provider, scope.chatId)
      await vi.waitFor(() => expect(provider.generationRequests()).toHaveLength(2))
      await backgroundTick()
    })
    expectAtMostOneGenerationCallPerScope(rerun, generationScope)
    expect(rerun.filter(isGeneration)).toHaveLength(1)
    expect(generationText(rerun.find(isGeneration)!)).toContain(fresh)
  })
})

describe('generation cue (#141)', () => {
  it('marks only the first reply that runs under a generated policy in the scope', async () => {
    const provider = generationProvider()
    const { app, learning } = await harness()
    const scope = await reuseScope(app, learning, [
      { statement: 'Raft log replication order', outcome: 'partial' },
    ])
    provider.generate(() =>
      proposal([{ dial: 'depth', level: 'standard', citedIds: scope.attemptIds }]),
    )
    await grantReuse(app, scope)
    const view = await settledPolicy(app, scope.scopePath, (v) => v.generation !== undefined)

    await textTurn(app, provider, scope.chatId)
    await textTurn(app, provider, scope.chatId)
    const second = await postJson(app, `/projects/${scope.projectId}/chats`, {})
    const otherChatId = ((await second.json()) as { id: string }).id
    await textTurn(app, provider, otherChatId)

    const replies = (await chatMessages(app, scope.chatId)).filter(
      (message) => message.role === 'assistant',
    )
    expect(replies.map((message) => message.generatedPolicy)).toEqual([
      { snapshotId: view.generation!.snapshotId },
      undefined,
    ])
    const other = await chatMessages(app, otherChatId)
    expect(other.some((message) => message.generatedPolicy !== undefined)).toBe(false)
  })
})

const anyGeneration = (request: Parameters<typeof isGeneration>[0]): string | null =>
  isGeneration(request) ? 'scope' : null

describe('generation from the Learner profile at the first turn (#141)', () => {
  it('generates once at the first turn when the profile holds background, citing the entry', async () => {
    const provider = generationProvider()
    const { app } = await harness()
    const background = await addStated(
      app,
      '5 years writing Go services, new to consensus',
      undefined,
      'background',
    )
    const chat = await createChat(app)
    const chatPath = `/chats/${chat.id}`
    provider.generate(() =>
      proposal([
        { dial: 'depth', level: 'standard', citedIds: [background.id] },
        { dial: 'sequence', level: 'predict_then_explain', citedIds: [background.id] },
      ]),
    )

    const first = await requestsDuring(provider.api, async () => {
      await textTurn(app, provider, chat.id, 'Explain Raft leader election')
      await vi.waitFor(() => expect(provider.generationRequests()).toHaveLength(1))
    })
    expectAtMostOneGenerationCallPerScope(first, anyGeneration)
    expect(generationText(provider.generationRequests()[0]!)).toContain(
      '5 years writing Go services, new to consensus',
    )
    const view = await settledPolicy(app, chatPath, (v) => v.generation !== undefined)
    expect(view.generation!.trigger).toBe('profile')
    expect(dialOf(view, 'depth')).toMatchObject({
      level: 'standard',
      source: 'generated',
      citedIds: [background.id],
    })
    expect(dialOf(view, 'sequence').source).toBe('default')

    const later = await requestsDuring(provider.api, async () => {
      await textTurn(app, provider, chat.id, 'And log replication?')
      await backgroundTick()
    })
    expectNoGenerationCall(later, anyGeneration)
  })

  it('makes no generation call when the profile is paused', async () => {
    const provider = generationProvider()
    const { app } = await harness()
    await addStated(app, '5 years writing Go services, new to consensus', undefined, 'background')
    const paused = await send(app, 'PATCH', '/profile', { paused: true })
    expect(paused.status).toBe(200)
    const chat = await createChat(app)

    const requests = await requestsDuring(provider.api, async () => {
      await textTurn(app, provider, chat.id, 'Explain Raft leader election')
      await backgroundTick()
    })
    expectNoGenerationCall(requests, anyGeneration)
  })

  it('does not generate from Stated preference or interest entries alone', async () => {
    const provider = generationProvider()
    const { app } = await harness()
    await addStated(app, 'Likes a short explanation before code', undefined, 'preference')
    await addStated(app, 'Plays jazz piano', undefined, 'interest')
    const chat = await createChat(app)

    const requests = await requestsDuring(provider.api, async () => {
      await textTurn(app, provider, chat.id, 'Explain Raft leader election')
      await backgroundTick()
    })
    expectNoGenerationCall(requests, anyGeneration)
  })

  it('does not generate from a dial-linked Stated entry alone', async () => {
    const provider = generationProvider()
    const { app } = await harness()
    await addStated(app, 'Show me worked steps first', { dial: 'hint_start', level: 'worked_step' })
    const chat = await createChat(app)

    const requests = await requestsDuring(provider.api, async () => {
      await textTurn(app, provider, chat.id, 'Explain Raft leader election')
      await backgroundTick()
    })
    expectNoGenerationCall(requests, anyGeneration)
  })

  it('leaves profile entries out of a Reused-attempt generation while paused', async () => {
    const provider = generationProvider()
    const { app, learning } = await harness()
    await addStated(app, 'Teaches high-school physics', undefined, 'background')
    await send(app, 'PATCH', '/profile', { paused: true })
    const scope = await reuseScope(app, learning, [
      { statement: 'Raft log replication order', outcome: 'partial' },
    ])
    provider.generate(() =>
      proposal([{ dial: 'depth', level: 'standard', citedIds: scope.attemptIds }]),
    )

    await grantReuse(app, scope)
    await settledPolicy(app, scope.scopePath, (v) => v.generation !== undefined)
    expect(generationText(provider.generationRequests()[0]!)).not.toContain(
      'Teaches high-school physics',
    )
  })
})

describe('Worked example step 1 (#134)', () => {
  it('writes a default snapshot at creation, then generates once citing only background and Observed entries', async () => {
    const provider = generationProvider()
    const { app } = await harness()
    const background = await addStated(
      app,
      '5 years writing Go services, new to consensus',
      undefined,
      'background',
    )
    const preference = await addStated(
      app,
      'Likes a prose explanation before any code',
      undefined,
      'preference',
    )
    provider.generate(() => jsonError(500, 'api_error', 'not this scope'))
    for (const text of ['Show me a code example', 'A code example please']) {
      const chat = await createChat(app)
      provider.turn(() =>
        sseResponse(
          replyWithNote('Here is code.', {
            kind: 'profile-entry',
            entryKind: 'observed',
            text: 'Asks for a code example after prose',
            quotes: ['code example'],
          }),
        ),
      )
      await postTurn(app, { chatId: chat.id, text })
    }
    const observed = entryByText(await readProfile(app), 'Asks for a code example after prose')!
    expect(observed).toMatchObject({ state: 'active', confidence: 'supported' })
    await backgroundTick()

    const project = await createProjectChat(app, {
      title: 'Understand Raft well enough to implement it',
      goal: 'Implement Raft',
    })
    const scopePath = `/projects/${project.projectId}`
    const created = (await getPolicy(app, scopePath)).body
    expect(created.changes).toEqual([])
    expect(created.dials.every((dial) => dial.source === 'default')).toBe(true)

    provider.generate(() =>
      proposal([
        { dial: 'depth', level: 'standard', citedIds: [background.id] },
        { dial: 'guidance', level: 'guided_problem', citedIds: [preference.id] },
        { dial: 'hint_start', level: 'worked_step', citedIds: [observed.id] },
        { dial: 'sequence', level: 'predict_then_explain', citedIds: [background.id] },
      ]),
    )
    const first = await requestsDuring(provider.api, async () => {
      await textTurn(app, provider, project.chatId, 'Where do I start with Raft?')
      await vi.waitFor(() => expect(provider.generationRequests()).toHaveLength(3))
    })
    expect(first.filter(isGeneration)).toHaveLength(1)
    const view = await settledPolicy(app, scopePath, (v) => v.generation !== undefined)
    expect(created.snapshotId).not.toBe(view.snapshotId)
    expect(dialOf(view, 'depth')).toMatchObject({
      level: 'standard',
      source: 'generated',
      citedIds: [background.id],
    })
    expect(dialOf(view, 'hint_start')).toMatchObject({
      level: 'worked_step',
      source: 'generated',
      citedIds: [observed.id],
    })
    expect(dialOf(view, 'guidance')).toMatchObject({
      level: 'independent_problem',
      source: 'default',
    })
    expect(dialOf(view, 'sequence').source).toBe('default')
  })
})
