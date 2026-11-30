import { PracticeEditor } from './practice-editor'
import type { LearningVariantProps } from './prototype-model'
import { Recap } from './recap'
import {
  ChatComposer,
  ConversationHistory,
  ModelContinuityNotice,
  WorkspaceHeader,
} from './workspace-chrome'

function CompanionVariant({ session }: { session: LearningVariantProps }) {
  const handleModelChange = session.onModelChange
  const handleStartFresh = session.onStartFresh
  const handleResume = session.onResume
  const handleSend = session.onSend
  return (
    <div className="prototype-shell">
      <WorkspaceHeader model={session.model} onModelChange={handleModelChange} />
      <main className="companion-grid">
        <aside className="companion-rail" aria-label="Learning continuity and practice">
          {session.practice.active ? (
            <PracticeEditor session={session} />
          ) : (
            <Recap
              scenario={session.scenario}
              practice={session.practice}
              onStartFresh={handleStartFresh}
              onResume={handleResume}
            />
          )}
        </aside>
        <section className="companion-conversation" aria-label="Conversation with Moko">
          {session.modelSwitched && !session.practice.active ? (
            <ModelContinuityNotice />
          ) : undefined}
          <ConversationHistory
            scenario={session.scenario}
            continued={session.continued}
            messages={session.messages}
            model={session.model}
          />
          <ChatComposer onSend={handleSend} />
        </section>
      </main>
    </div>
  )
}

export { CompanionVariant }
