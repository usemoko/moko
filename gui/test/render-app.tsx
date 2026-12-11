import { RouterProvider, createMemoryHistory } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import { createAppRouter } from '../src/router'

function ensureMatchMedia(): void {
  if (typeof window.matchMedia === 'function') {
    return
  }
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
}

export function renderApp(initialPath = '/') {
  ensureMatchMedia()
  const history = createMemoryHistory({ initialEntries: [initialPath] })
  const router = createAppRouter(history)
  return { router, ...render(<RouterProvider router={router} />) }
}

export async function findSidebar(): Promise<HTMLElement> {
  return waitFor(() => {
    const element = document.querySelector<HTMLElement>('[data-slot="sidebar"]')
    if (element === null) {
      throw new Error('Sidebar not rendered')
    }
    return element
  })
}

export async function chooseRowAction(
  sidebar: HTMLElement,
  rowTitle: string,
  item: string,
): Promise<void> {
  fireEvent.click(await within(sidebar).findByRole('button', { name: `Actions for ${rowTitle}` }))
  fireEvent.click(await screen.findByRole('menuitem', { name: item }))
}

export async function findMessageBox(): Promise<HTMLTextAreaElement> {
  await waitFor(() => {
    const opened =
      screen.queryByRole('group', { name: 'Conversation' }) ??
      screen.queryByRole('list', { name: 'Suggested prompts' })
    if (opened === null) throw new Error('Chat has not opened')
  })
  return waitFor(() => {
    const box = screen.getByRole('textbox', { name: 'Message' }) as HTMLTextAreaElement
    if (box.disabled) {
      throw new Error('Composer is disabled')
    }
    return box
  })
}

export async function startProjectFromChat(): Promise<void> {
  fireEvent.click(await screen.findByRole('button', { name: 'Chat actions' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Start a Project from this chat' }))
}
