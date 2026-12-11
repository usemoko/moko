import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { harness } from './grounded-turns-harness'
import { collect, mockSequence, toolReply } from './kimi-turn-helpers'
import { kimiChatReply } from './kimi/helpers'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Tutor opens the code editor', () => {
  it('keeps answering and announces the editor before done', async () => {
    const { app, learning } = await harness('kimi')
    const chat = learning.createChat()
    mockSequence([
      toolReply('open_code_editor', {
        language: 'python',
        name: 'two_sum.py',
        starter: 'def two_sum(nums, target):\n    # return the two indices\n    pass',
      }),
      kimiChatReply('Try writing two_sum in the editor.'),
    ])

    const events = await collect(app, chat.id, 'Can I try writing it?')
    expect(events.map((event) => event.event).slice(-2)).toEqual(['code-editor-open', 'done'])
    expect(JSON.parse(events.at(-2)!.data)).toEqual({
      language: 'python',
      name: 'two_sum.py',
      starter: 'def two_sum(nums, target):\n    # return the two indices\n    pass',
    })
    expect(JSON.parse(events.at(-1)!.data)).toMatchObject({
      text: 'Try writing two_sum in the editor.',
    })
  })

  it('refuses a starter that goes beyond a signature, and opens on the retry', async () => {
    const { app, learning } = await harness('kimi')
    const chat = learning.createChat()
    const requests = mockSequence([
      toolReply('open_code_editor', {
        language: 'python',
        starter: 'def two_sum(nums, target):\n    seen = {}\n    for i, n in enumerate(nums):',
      }),
      toolReply('open_code_editor', {
        language: 'python',
        starter: 'def two_sum(nums, target):\n    ...',
      }),
      kimiChatReply('The editor is open.'),
    ])

    const events = await collect(app, chat.id, 'Let me write it.')
    expect(JSON.stringify(requests[1]?.messages)).toContain('Starter refused')
    expect(events.map((event) => event.event).slice(-2)).toEqual(['code-editor-open', 'done'])
    expect(JSON.parse(events.at(-2)!.data)).toEqual({
      language: 'python',
      starter: 'def two_sum(nums, target):\n    ...',
    })
  })

  it.each([
    ['more than 3 lines', 'def f(a):\n    # hint\n    # more\n    pass'],
    ['two signatures', 'def f(a):\n    pass\ndef g(b):'],
    ['a body line', 'function f(a) {\n  return a\n}'],
  ])('does not open the editor for a starter with %s', async (_label, starter) => {
    const { app, learning } = await harness('kimi')
    const chat = learning.createChat()
    mockSequence([
      toolReply('open_code_editor', { language: 'javascript', starter }),
      kimiChatReply('Write it in the chat instead.'),
    ])

    const events = await collect(app, chat.id, 'Let me write it.')
    expect(events.map((event) => event.event)).not.toContain('code-editor-open')
    expect(events.at(-1)?.event).toBe('done')
  })

  it('refuses a language the editor does not support', async () => {
    const { app, learning } = await harness('kimi')
    const chat = learning.createChat()
    mockSequence([
      toolReply('open_code_editor', { language: 'rust' }),
      kimiChatReply('Write it in the chat instead.'),
    ])

    const events = await collect(app, chat.id, 'Let me write it in Rust.')
    expect(events.map((event) => event.event)).not.toContain('code-editor-open')
    expect(events.at(-1)?.event).toBe('done')
  })

  it('accepts a JavaScript signature with a comment and closing brace', async () => {
    const { app, learning } = await harness('kimi')
    const chat = learning.createChat()
    mockSequence([
      toolReply('open_code_editor', {
        language: 'javascript',
        starter: 'function twoSum(nums, target) {\n  // return the two indices\n}',
      }),
      kimiChatReply('Over to you.'),
    ])

    const events = await collect(app, chat.id, 'JS please.')
    expect(events.at(-2)?.event).toBe('code-editor-open')
  })

  it('gives one retry after a refusal and no more, like annotate_code', async () => {
    const { app, learning } = await harness('kimi')
    const chat = learning.createChat()
    const tooLong = { language: 'python', starter: 'def f(a):\n    b = a\n    return b' }
    const requests = mockSequence([
      toolReply('open_code_editor', tooLong),
      toolReply('open_code_editor', tooLong),
      toolReply('open_code_editor', { language: 'python' }),
      kimiChatReply('Write it in the chat instead.'),
    ])

    const events = await collect(app, chat.id, 'Let me write it.')
    expect(JSON.stringify(requests[1]?.messages)).not.toContain('No more retries')
    expect(JSON.stringify(requests[2]?.messages)).toContain('No more retries')
    expect(JSON.stringify(requests[3]?.messages)).toContain('No more retries')
    expect(events.map((event) => event.event)).not.toContain('code-editor-open')
  })

  it('tells the tutor to open the editor when it invites the learner to write code', async () => {
    const { app, learning } = await harness('kimi')
    const chat = learning.createChat()
    const requests = mockSequence([kimiChatReply('Sure.')])

    await collect(app, chat.id, 'What is a hash map?')
    expect(JSON.stringify(requests[0]?.tools ?? [])).toContain('open_code_editor')
    expect(JSON.stringify(requests[0]?.messages)).toContain(
      'When you invite the learner to write code',
    )
  })
})
