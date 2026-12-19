import { Alert, AlertDescription } from '@moko/ui/components/alert'
import { Button } from '@moko/ui/components/button'
import { useNavigate } from '@tanstack/react-router'
import { Code } from 'lucide-react'

import type { ChatDiscussionReference } from '../../lib/chat'
import { useAppNavigation } from '../../lib/navigation'
import { useWorkspace } from '../../lib/workspace'
import type { ComposerCommand } from '../composer/composer-suggestions'
import { DockComposer } from '../dock-composer'
import type { Suggestion } from '../home/suggestions'
import { InlineError } from '../inline-error'
import { DiagnosticNext } from './diagnostic-next'
import { FiledCue } from './filed-cue'
import { needsFeedback } from './grounding'
import { GroundingDecision } from './grounding-decision'
import { HintOffer } from './hint-offer'
import { JustPlanIt } from './just-plan-it'
import { PredictionCheck } from './prediction-check'
import { SuggestionPills } from './suggestion-pills'
import type { ChatSession } from './use-chat-session'
import { usePredictionCheck } from './use-prediction-check'

function discussionAttachment(
  discussion: ChatDiscussionReference | undefined,
  onRemove: () => void,
) {
  if (discussion === undefined) {
    return undefined
  }
  return { label: 'Discussing claim', text: discussion.claimText, onRemove }
}

function composerDisabledReason(session: ChatSession): string | undefined {
  if (session.auth.reLogin.length > 0) {
    return 'Reconnect your account to continue'
  }
  if (!session.loggedIn) {
    return 'Connect an account to start chatting'
  }
  return session.canUseProvider ? undefined : 'Choose a model to continue'
}

function ChatErrors({ session }: { session: ChatSession }) {
  const { state } = session
  const canRetryTurn =
    state.turnError !== undefined &&
    state.pendingTurn !== undefined &&
    state.groundingPrompt === undefined &&
    session.canUseProvider
  return (
    <>
      {state.practiceLoadError ? (
        <InlineError message={state.practiceLoadError} onRetry={session.retryPracticeLoad} />
      ) : undefined}
      {state.crudError ? <InlineError message={state.crudError} /> : undefined}
      {state.turnError ? (
        <InlineError
          message={state.turnError}
          onRetry={canRetryTurn ? session.retryTurn : undefined}
        />
      ) : undefined}
    </>
  )
}

function PracticeNotices({ session }: { session: ChatSession }) {
  const { state } = session
  const { practice } = state
  const hint = practice?.status === 'active' ? practice.hintOffer : undefined
  const showFeedbackRetry =
    needsFeedback(practice) &&
    session.canUseProvider &&
    !session.busy &&
    state.groundingPrompt === undefined
  return (
    <>
      {hint === undefined ? undefined : (
        <HintOffer hintId={hint.id} busy={session.busy} onAction={session.hintAction} />
      )}
      {showFeedbackRetry ? (
        <div>
          <Button type="button" variant="secondary" size="sm" onClick={session.retryFeedback}>
            Retry feedback
          </Button>
        </div>
      ) : undefined}
    </>
  )
}

interface CodeEditorToggle {
  open: boolean
  toggle: () => void
}

function CodeEditorChip({ editor }: { editor: CodeEditorToggle }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="text-ui"
      aria-label="Open code editor"
      aria-pressed={editor.open}
      onClick={editor.toggle}
    >
      <Code size={14} strokeWidth={1.5} aria-hidden="true" className="text-muted-foreground" />
      Code
    </Button>
  )
}

function ComposerArea({
  session,
  codeEditor,
}: {
  session: ChatSession
  codeEditor?: CodeEditorToggle
}) {
  const { discussion, setDiscussion } = useWorkspace()
  const navigation = useAppNavigation()
  const { state } = session
  const handleRemove = (): void => setDiscussion(undefined)
  const disabledReason = composerDisabledReason(session)
  const projectId = session.ownerProjectId ?? undefined
  const chat = state.selected?.chat
  const commands: ComposerCommand[] = []
  if (chat) {
    commands.push({
      name: 'practice',
      description: 'Open Practice for this chat.',
      run: () => void navigation.practice(chat.id, projectId),
    })
  }
  if (codeEditor) {
    commands.push({
      name: 'code',
      description: 'Open the code editor beside the chat.',
      run: () => {
        if (!codeEditor.open) codeEditor.toggle()
      },
    })
  }
  if (projectId) {
    commands.push({
      name: 'sources',
      description: 'Open the Project’s Sources screen.',
      run: () => void navigation.sources(projectId),
    })
  }
  const sourceSelection =
    discussion?.scope === 'project-focus'
      ? undefined
      : { ids: state.sourceIds, setIds: state.setSourceIds }

  return (
    <DockComposer
      value={state.draft}
      onChange={state.setDraft}
      onSubmit={session.sendMessage}
      disabledReason={
        disabledReason ?? (state.selected === undefined ? 'Loading chat…' : undefined)
      }
      streaming={state.streaming}
      onStop={session.stop}
      attachment={discussionAttachment(discussion, handleRemove)}
      projectId={projectId}
      sourceSelection={sourceSelection}
      files={{ items: state.files, change: state.setFiles }}
      commands={commands}
      inputRef={session.composerInput}
      {...(codeEditor === undefined ? {} : { footerStart: <CodeEditorChip editor={codeEditor} /> })}
      typeToFocus
    />
  )
}

function ReconnectAlert() {
  const navigate = useNavigate()
  const handleReconnect = () => {
    void navigate({ to: '/settings' })
  }
  return (
    <Alert variant="warning" className="flex items-center justify-between gap-3">
      <AlertDescription>Your account needs to sign in again.</AlertDescription>
      <Button type="button" size="sm" onClick={handleReconnect}>
        Reconnect
      </Button>
    </Alert>
  )
}

function PredictionNotice({ session }: { session: ChatSession }) {
  const navigate = useNavigate()
  const { state } = session
  const controls = usePredictionCheck(state.selected?.chat.id, state.streaming)
  if (controls === undefined) return undefined
  return (
    <PredictionCheck
      controls={controls}
      onSetup={() => void navigate({ to: '/settings', search: { tab: 'execution' } })}
    />
  )
}

export function ChatFooter({
  session,
  suggestions = [],
  codeEditor,
}: {
  session: ChatSession
  suggestions?: Suggestion[]
  codeEditor?: CodeEditorToggle
}) {
  const { state } = session
  const { filing, projects } = useWorkspace()
  const prompt = state.groundingPrompt
  const chat = state.selected?.chat
  const project = projects.find((item) => item.id === chat?.projectId)
  return (
    <div className="flex flex-col gap-3">
      <ChatErrors session={session} />
      <PracticeNotices session={session} />
      <PredictionNotice key={state.selected?.chat.id} session={session} />
      {filing !== undefined && filing.chatId === state.selected?.chat.id && !state.streaming ? (
        <FiledCue filing={filing} />
      ) : undefined}
      {session.auth.reLogin.length > 0 ? <ReconnectAlert /> : undefined}
      {prompt === undefined && suggestions.length > 0 && state.draft === '' ? (
        <SuggestionPills suggestions={suggestions} onPick={state.setDraft} />
      ) : undefined}
      {prompt === undefined && project !== undefined && chat !== undefined ? (
        <div className="flex flex-wrap items-center gap-2 empty:hidden">
          <DiagnosticNext
            project={project}
            chatId={chat.id}
            busy={session.busy}
            onAction={session.sendAction}
          />
          <JustPlanIt project={project} chatId={chat.id} streaming={state.streaming} />
        </div>
      ) : undefined}
      {prompt === undefined ? (
        <ComposerArea session={session} {...(codeEditor === undefined ? {} : { codeEditor })} />
      ) : (
        <GroundingDecision
          prompt={prompt}
          auth={session.auth}
          busy={session.busy}
          confirming={session.confirming}
          canUseProvider={session.canUseProvider}
          onConfirm={session.confirmGrounding}
          onGeneralHelp={session.generalHelp}
        />
      )}
    </div>
  )
}
