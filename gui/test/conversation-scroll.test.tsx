import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test'

import type { ChatMessage } from '../src/lib/chat'

vi.mock('../src/lib/navigation', () => ({
  useAppNavigation: () => ({ path: vi.fn() }),
}))

import { createStreamTextStore } from '../src/components/chat/stream-text-store'
import { ConversationView } from '../src/components/conversation-view'

const ITEM_HEIGHT = 100
const VIEWPORT_HEIGHT = 500

const scrollTops = new WeakMap<Element, number>()
const layout = { extraHeight: 0 }
const resizeCallbacks = new Set<() => void>()

class StubResizeObserver {
  callback: () => void
  constructor(callback: () => void) {
    this.callback = callback
  }
  observe(): void {
    resizeCallbacks.add(this.callback)
  }
  unobserve(): void {}
  disconnect(): void {
    resizeCallbacks.delete(this.callback)
  }
}

function grow(height: number): void {
  layout.extraHeight += height
  act(() => {
    for (const callback of resizeCallbacks) callback()
  })
}
const scrollTo = vi.fn(function (this: HTMLElement, options: ScrollToOptions) {
  scrollTops.set(this, options.top ?? 0)
})
const saved = {
  rect: HTMLElement.prototype.getBoundingClientRect,
  scrollTop: Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop'),
  scrollHeight: Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight'),
  clientHeight: Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight'),
  scrollTo: HTMLElement.prototype.scrollTo,
}

function viewportOf(element: Element): Element | null {
  return element.closest('[data-slot="message-scroller-viewport"]')
}

function itemsIn(viewport: Element): Element[] {
  return Array.from(viewport.querySelectorAll('[data-message-id]'))
}

function fakeRect(top: number, height: number): DOMRect {
  return { top, bottom: top + height, height, left: 0, right: 0, width: 0, x: 0, y: top } as DOMRect
}

beforeAll(() => {
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    if (this.dataset.slot === 'message-scroller-viewport') {
      return fakeRect(0, VIEWPORT_HEIGHT)
    }
    const viewport = viewportOf(this)
    if (this.dataset.messageId !== undefined && viewport) {
      const index = itemsIn(viewport).indexOf(this)
      return fakeRect(index * ITEM_HEIGHT - (scrollTops.get(viewport) ?? 0), ITEM_HEIGHT)
    }
    return fakeRect(0, 0)
  }
  Object.defineProperty(Element.prototype, 'scrollTop', {
    configurable: true,
    get(this: Element) {
      return scrollTops.get(this) ?? 0
    },
    set(this: Element, value: number) {
      scrollTops.set(this, value)
    },
  })
  Object.defineProperty(Element.prototype, 'scrollHeight', {
    configurable: true,
    get(this: Element) {
      return itemsIn(this).length * ITEM_HEIGHT + layout.extraHeight
    },
  })
  Object.defineProperty(Element.prototype, 'clientHeight', {
    configurable: true,
    get(this: Element) {
      return (this as HTMLElement).dataset.slot === 'message-scroller-viewport'
        ? VIEWPORT_HEIGHT
        : 0
    },
  })
  HTMLElement.prototype.scrollTo = scrollTo as typeof HTMLElement.prototype.scrollTo
})

afterAll(() => {
  HTMLElement.prototype.getBoundingClientRect = saved.rect
  HTMLElement.prototype.scrollTo = saved.scrollTo
  for (const key of ['scrollTop', 'scrollHeight', 'clientHeight'] as const) {
    const descriptor = saved[key]
    if (descriptor) {
      Object.defineProperty(Element.prototype, key, descriptor)
    }
  }
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  layout.extraHeight = 0
  resizeCallbacks.clear()
  scrollTo.mockClear()
})

function history(turns: number): ChatMessage[] {
  return Array.from({ length: turns }, (_, turn): ChatMessage[] => [
    { role: 'user', text: `Question ${turn}`, createdAt: turn * 2 },
    {
      role: 'assistant',
      text: `Answer ${turn}`,
      createdAt: turn * 2 + 1,
      provider: 'openai',
      account: 'account',
      model: 'model',
    },
  ]).flat()
}

const stream = createStreamTextStore()

function conversation(messages: ChatMessage[], streaming = false) {
  stream.set(streaming ? '' : undefined)
  return (
    <ConversationView
      chatId="chat-1"
      messages={messages}
      stream={stream}
      streaming={streaming}
      accounts={[]}
    />
  )
}

function viewport(): HTMLElement {
  return screen.getByRole('region', { name: 'Messages' })
}

function jumpButton(): HTMLElement {
  return screen.getByRole('button', { name: 'Jump to latest message', hidden: true })
}

describe('ConversationView scrolling', () => {
  it('opens a chat at its latest message without animating', () => {
    render(conversation(history(5)))

    expect(scrollTo).toHaveBeenLastCalledWith({ top: 500, behavior: 'auto' })
    expect(viewport().scrollTop).toBe(500)
  })

  it('scrolls a sent message to the top while the reply streams', async () => {
    const messages = history(5)
    const { rerender } = render(conversation(messages))

    rerender(
      conversation([...messages, { role: 'user', text: 'Next question', createdAt: 99 }], true),
    )

    await waitFor(() => expect(viewport().scrollTop).toBe(10 * ITEM_HEIGHT))
    const spacer = viewport().querySelector<HTMLElement>('[data-message-scroller-spacer]')
    expect(spacer?.hidden).toBe(false)
    expect(spacer?.style.height).toBe('300px')
  })

  it('shows the jump-to-latest button only while the latest message is out of view', () => {
    render(conversation(history(5)))
    expect(jumpButton().dataset.active).toBe('false')

    act(() => {
      viewport().scrollTop = 100
      fireEvent.scroll(viewport())
    })
    expect(jumpButton().dataset.active).toBe('true')

    act(() => {
      viewport().scrollTop = 500
      fireEvent.scroll(viewport())
    })
    expect(jumpButton().dataset.active).toBe('false')
  })

  it('jumps to the end of the conversation when the button is pressed', () => {
    render(conversation(history(5)))
    act(() => {
      viewport().scrollTop = 0
      fireEvent.scroll(viewport())
    })
    scrollTo.mockClear()

    fireEvent.click(screen.getByRole('button', { name: 'Jump to latest message' }))

    expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ top: 500 }))
  })

  it('exposes the conversation scrollbar width so the composer can line up with the column', () => {
    const offsetWidth = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(800)
    const clientWidth = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(785)
    const { unmount } = render(conversation(history(1)))

    expect(document.documentElement.style.getPropertyValue('--conversation-gutter')).toBe('15px')

    unmount()
    expect(document.documentElement.style.getPropertyValue('--conversation-gutter')).toBe('')
    offsetWidth.mockRestore()
    clientWidth.mockRestore()
  })

  it('keeps an opened chat at its latest message while its content finishes laying out', () => {
    vi.stubGlobal('ResizeObserver', StubResizeObserver)
    render(conversation(history(5)))

    grow(400)

    expect(viewport().scrollTop).toBe(900)
  })

  it('stops following layout growth once the learner scrolls', () => {
    vi.stubGlobal('ResizeObserver', StubResizeObserver)
    render(conversation(history(5)))

    fireEvent.wheel(viewport())
    grow(400)

    expect(viewport().scrollTop).toBe(500)
  })

  it('stops following layout growth once the learner types', () => {
    vi.stubGlobal('ResizeObserver', StubResizeObserver)
    render(conversation(history(5)))

    fireEvent.keyDown(document.body, { key: 'a' })
    grow(400)

    expect(viewport().scrollTop).toBe(500)
  })

  it('keeps a sent message in place when its reply finishes', async () => {
    const messages = [
      ...history(5),
      { role: 'user', text: 'Next question', createdAt: 99 } as const,
    ]
    const { rerender } = render(conversation(history(5)))
    rerender(conversation(messages, true))
    await waitFor(() => expect(viewport().scrollTop).toBe(10 * ITEM_HEIGHT))

    rerender(
      conversation([
        ...messages,
        {
          role: 'assistant',
          text: 'Next answer',
          createdAt: 100,
          provider: 'openai',
          account: 'account',
          model: 'model',
        },
      ]),
    )
    await new Promise((resolve) => setTimeout(resolve, 50))

    expect(viewport().scrollTop).toBe(10 * ITEM_HEIGHT)
  })
})
