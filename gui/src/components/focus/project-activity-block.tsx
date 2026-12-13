import type { FocusActivity } from '@moko/agent-contract/focus'

import { useWorkspace } from '../../lib/workspace'
import { ActivityBlock } from './activity-block'

export function ProjectActivityBlock({
  activity,
  onResume,
}: {
  activity: FocusActivity
  onResume?: (chatId: string) => void
}) {
  const { chats } = useWorkspace()
  const chatId = activity.exchange ? activity.chatId : undefined
  const title = chats.find((chat) => chat.id === chatId)?.title.trim()
  const handleContinue = onResume && chatId !== undefined ? (): void => onResume(chatId) : undefined
  return (
    <ActivityBlock
      activity={activity}
      overline="Where you left off"
      chatTitle={title || undefined}
      onContinue={handleContinue}
    />
  )
}
