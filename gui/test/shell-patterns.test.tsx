import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { AppShell } from '../src/components/app-shell'
import { AppSidebar } from '../src/components/app-sidebar'
import type { AppSidebarProps } from '../src/components/app-sidebar'
import { ContextPanel } from '../src/components/context-panel'
import { ViewHeader } from '../src/components/view-header'

beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
      onchange: null,
    }),
  })
})

afterEach(() => {
  cleanup()
})

function sidebarProps(overrides: Partial<AppSidebarProps> = {}): AppSidebarProps {
  return {
    projects: [{ id: 'p1', title: 'Spanish' }],
    chats: [
      { id: 'c1', title: 'Verbs', projectId: 'p1' },
      { id: 'c2', title: 'Loose chat', practicePending: true },
      { id: 'c3', title: '' },
    ],
    activeChatId: 'c2',
    onHome: vi.fn(),
    onSearch: vi.fn(),
    onNewChat: vi.fn(),
    onNewProject: vi.fn(),
    onOpenChat: vi.fn(),
    onOpenProject: vi.fn(),
    onRenameChat: vi.fn(),
    onDeleteChat: vi.fn(),
    onOpenSources: vi.fn(),
    onEditProjectGoal: vi.fn(),
    onDeleteProject: vi.fn(),
    ...overrides,
  }
}

function renderSidebar(props: AppSidebarProps) {
  return render(
    <AppShell sidebar={<AppSidebar {...props} />} header={<div>hdr</div>}>
      body
    </AppShell>,
  )
}

describe('ViewHeader', () => {
  it('renders crumbs, title, document title and tab changes', () => {
    const onTabChange = vi.fn()
    const onClick = vi.fn()
    render(
      <AppShell
        sidebar={<div>side</div>}
        header={
          <ViewHeader
            crumbs={[{ label: 'Projects', onClick }]}
            title="Spanish"
            tabs={[
              { value: 'a', label: 'Overview' },
              { value: 'b', label: 'Sources' },
            ]}
            activeTab="a"
            onTabChange={onTabChange}
          />
        }
      >
        x
      </AppShell>,
    )
    expect(document.title).toBe('Spanish — Moko')
    expect(screen.getByRole('heading', { level: 1, name: 'Spanish' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Projects' }))
    expect(onClick).toHaveBeenCalled()
    fireEvent.click(screen.getByRole('tab', { name: 'Sources' }))
    expect(onTabChange).toHaveBeenCalledWith('b')
  })
})

describe('ContextPanel', () => {
  it('renders aside and closes via Escape and button', () => {
    const onClose = vi.fn()
    render(
      <ContextPanel open title="Details" onClose={onClose}>
        content
      </ContextPanel>,
    )
    expect(screen.getByRole('complementary', { name: 'Details' })).toBeTruthy()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Close panel' }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('renders nothing when closed', () => {
    render(
      <ContextPanel open={false} title="Details" onClose={vi.fn()}>
        content
      </ContextPanel>,
    )
    expect(screen.queryByRole('complementary')).toBeNull()
  })
})

describe('AppSidebar', () => {
  it('groups chats, marks active and exposes practice state', () => {
    const props = sidebarProps()
    renderSidebar(props)
    expect(screen.getByText('Untitled chat')).toBeTruthy()
    const loose = screen.getByRole('button', { name: /^Loose chat/ })
    expect(loose.getAttribute('aria-current')).toBe('page')
    expect(within(loose).getByText('Practice in progress').className).toContain('sr-only')
    fireEvent.click(loose)
    expect(props.onOpenChat).toHaveBeenCalledWith('c2')
    expect(screen.getByRole('button', { name: 'Toggle Spanish' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'New chat' }))
    expect(props.onNewChat).toHaveBeenCalledWith()
  })

  it('project actions end with Delete', async () => {
    const props = sidebarProps()
    renderSidebar(props)
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Spanish' }))
    const items = await screen.findAllByRole('menuitem')
    expect(items.at(-1)?.textContent).toBe('Delete')
    fireEvent.click(items.at(-1) as HTMLElement)
    expect(props.onDeleteProject).toHaveBeenCalledWith('p1')
  })
})

describe('AppSidebar project menu', () => {
  it.each([
    ['Open', 'onOpenProject', ['p1']],
    ['New chat', 'onNewChat', ['p1']],
    ['Sources', 'onOpenSources', ['p1']],
    ['Edit goal', 'onEditProjectGoal', ['p1']],
  ] as const)('%s calls %s with the project id', async (label, handler, args) => {
    const props = sidebarProps()
    renderSidebar(props)
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Spanish' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: label }))
    expect(props[handler]).toHaveBeenCalledWith(...args)
  })

  it('chat rows delete through the actions menu', async () => {
    const props = sidebarProps()
    renderSidebar(props)
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Loose chat' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    expect(props.onDeleteChat).toHaveBeenCalledWith('c2')
  })
})

describe('AppShell', () => {
  it('renders all slots', () => {
    render(
      <AppShell
        sidebar={<div>side</div>}
        header={<div>head</div>}
        panel={<div>panel</div>}
        footer={<div>foot</div>}
      >
        body
      </AppShell>,
    )
    for (const text of ['side', 'head', 'panel', 'foot', 'body']) {
      expect(screen.getByText(text)).toBeTruthy()
    }
  })
})
