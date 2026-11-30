import { PracticeEditor } from './practice-editor'
import type { LearningVariantProps } from './prototype-model'
import { Recap } from './recap'
import {
  ChatComposer,
  ConversationHistory,
  ModelContinuityNotice,
  WorkspaceHeader,
} from './workspace-chrome'

function ConversationVariant({ session }: { session: LearningVariantProps }) {
  const handleModelChange = session.onModelChange
  const handleStartFresh = session.onStartFresh
  const handleResume = session.onResume
  const handleSend = session.onSend
  return (
    <div className="prototype-shell">
      <WorkspaceHeader model={session.model} onModelChange={handleModelChange} />
      <main className="conversation-layout">
        <ConversationHistory
          scenario={session.scenario}
          continued={session.continued}
          messages={session.messages}
          model={session.model}
        />
        <Recap
          scenario={session.scenario}
          practice={session.practice}
          onStartFresh={handleStartFresh}
          onResume={handleResume}
          layout="conversation"
        />
        {session.modelSwitched && !session.practice.active ? <ModelContinuityNotice /> : undefined}
        {session.practice.active ? <PracticeEditor session={session} /> : undefined}
        <ChatComposer onSend={handleSend} />
      </main>
    </div>
  )
}

export { ConversationVariant }
