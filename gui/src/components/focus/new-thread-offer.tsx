import type { ChatSummary, Project } from '@moko/agent-contract'
import { Button } from '@moko/ui/components/button'
import { Item, ItemActions, ItemContent, ItemTitle } from '@moko/ui/components/item'
import { GitBranchPlus } from 'lucide-react'
import { useState } from 'react'

import { useAppNavigation } from '../../lib/navigation'
import { lastActive } from '../home/activity-label'

const PLANNING_CHAT_TITLE = 'Setting a direction'
const MIN_UNSORTED = 2

function dismissKey(projectId: string, newest: string): string {
  return `moko.newThreadOffer.${projectId}.${newest}`
}

function readDismissed(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

export function NewThreadOffer({ project, chats }: { project: Project; chats: ChatSummary[] }) {
  const navigation = useAppNavigation()
  const planning = chats
    .filter((chat) => chat.title.trim() === PLANNING_CHAT_TITLE)
    .sort((a, b) => lastActive(b) - lastActive(a))[0]
  const unsorted = chats
    .filter(
      (chat) =>
        chat.thread === undefined &&
        chat.id !== planning?.id &&
        planning !== undefined &&
        chat.createdAt > planning.createdAt,
    )
    .sort((a, b) => lastActive(b) - lastActive(a))
  const newest = unsorted[0]
  const key = newest === undefined ? '' : dismissKey(project.id, newest.id)
  const [dismissed, setDismissed] = useState(() => key !== '' && readDismissed(key))
  if (
    project.graph === undefined ||
    planning === undefined ||
    newest === undefined ||
    unsorted.length < MIN_UNSORTED ||
    dismissed
  ) {
    return undefined
  }
  const topic = newest.title.trim() || 'these chats'
  const dismiss = (): void => {
    setDismissed(true)
    try {
      localStorage.setItem(key, '1')
    } catch {
      return
    }
  }
  const redraft = (): void => {
    const titles = unsorted.map((chat) => chat.title.trim() || 'Untitled chat').join('; ')
    void navigation.chat(planning.id, project.id, {
      message: `Add a thread to the direction for what I've been doing in these chats: ${titles}.`,
    })
  }
  return (
    <Item variant="outline" size="sm" className="flex-wrap" aria-label="New thread suggestion">
      <GitBranchPlus size={14} strokeWidth={1.5} aria-hidden="true" />
      <ItemContent>
        <ItemTitle className="text-ui font-normal">
          {unsorted.length} chats since your direction aren't on a thread. Add a "{topic}" thread to
          the direction?
        </ItemTitle>
      </ItemContent>
      <ItemActions className="max-sm:basis-full max-sm:justify-end">
        <Button type="button" size="xs" variant="ghost" onClick={dismiss}>
          Not now
        </Button>
        <Button type="button" size="xs" variant="secondary" onClick={redraft}>
          Add a thread
        </Button>
      </ItemActions>
    </Item>
  )
}
