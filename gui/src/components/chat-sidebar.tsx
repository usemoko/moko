import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@moko/ui/components/alert-dialog'
import { Button } from '@moko/ui/components/button'
import { useState } from 'react'

import type { ChatSummary } from '../lib/chat'

/**
 * Standalone chat sidebar (ticket #85): lists server-projected chats and
 * exposes create / open / confirmed-delete. The parent owns selection and
 * fetch; this component is presentational plus the delete confirmation.
 * Empty store titles render as "Untitled chat". Delete is icon-only so the
 * title button keeps width; the accessible name stays `Delete <title>`.
 */

interface ChatSidebarProps {
  chats: ChatSummary[]
  selectedId: string | undefined
  /** When true, create / open / delete controls are inert (in-flight IO or stream). */
  disabled?: boolean
  onNewChat: () => void
  onOpenChat: (chatId: string) => void
  onDeleteChat: (chatId: string) => void
}

function displayTitle(title: string): string {
  return title.trim().length > 0 ? title : 'Untitled chat'
}

function ChatSidebar({
  chats,
  selectedId,
  disabled = false,
  onNewChat,
  onOpenChat,
  onDeleteChat,
}: ChatSidebarProps) {
  const [pendingDelete, setPendingDelete] = useState<ChatSummary | undefined>(undefined)

  return (
    <aside
      aria-label="Chats"
      className="flex w-full flex-col gap-2 border-b border-sidebar-border bg-sidebar p-3 text-sidebar-foreground md:w-56 md:shrink-0 md:border-r md:border-b-0"
    >
      <h2 className="text-sm font-medium">Standalone chats</h2>
      <Button type="button" disabled={disabled} onClick={onNewChat}>
        New chat
      </Button>
      <ul className="flex flex-col gap-1">
        {chats.map((chat) => {
          const selected = chat.id === selectedId
          const title = displayTitle(chat.title)
          return (
            <li key={chat.id} className="flex min-w-0 items-center gap-1">
              <Button
                type="button"
                variant={selected ? 'secondary' : 'ghost'}
                className="min-w-0 flex-1 justify-start truncate"
                aria-current={selected ? 'true' : undefined}
                disabled={disabled}
                onClick={() => onOpenChat(chat.id)}
              >
                {title}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="shrink-0"
                disabled={disabled}
                aria-label={`Delete ${title}`}
                onClick={() => setPendingDelete(chat)}
              >
                <span aria-hidden="true">×</span>
              </Button>
            </li>
          )
        })}
      </ul>

      <AlertDialog
        open={pendingDelete !== undefined}
        onOpenChange={(open) => {
          if (!open) {
            setPendingDelete(undefined)
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete chat?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete
                ? `Delete “${displayTitle(pendingDelete.title)}” and its messages? This cannot be undone.`
                : undefined}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={disabled}
              onClick={() => {
                if (pendingDelete === undefined) {
                  return
                }
                const id = pendingDelete.id
                setPendingDelete(undefined)
                onDeleteChat(id)
              }}
            >
              Delete chat
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </aside>
  )
}

export { ChatSidebar }
