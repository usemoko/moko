import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import { Message, MessageContent, MessageGroup } from '@moko/ui/components/message'
import { NativeSelect, NativeSelectOption } from '@moko/ui/components/native-select'
import { Textarea } from '@moko/ui/components/textarea'
import { useId, useState } from 'react'

import { FEEDBACK, INITIAL_DRAFT, ORIGINAL_MODEL, PROBLEM } from './prototype-model'
import type { LearningVariantProps } from './prototype-model'

function WorkspaceHeader({
  model,
  onModelChange,
}: Pick<LearningVariantProps, 'model' | 'onModelChange'>) {
  return (
    <header className="workspace-header">
      <div className="workspace-brand" aria-label="Moko learning workspace">
        <span className="workspace-mark" aria-hidden="true">
          m
        </span>
        <strong>Moko</strong>
      </div>
      <div className="workspace-goal">
        <span>Learning goal</span>
        <strong>Predict stale reads after a successful write</strong>
      </div>
      <label className="workspace-model" htmlFor="prototype-model">
        <span>Model</span>
        <NativeSelect
          id="prototype-model"
          value={model}
          onChange={(event) => onModelChange(event.target.value)}
        >
          <NativeSelectOption value={ORIGINAL_MODEL}>{ORIGINAL_MODEL}</NativeSelectOption>
          <NativeSelectOption value="Claude Opus 4.5">Claude Opus 4.5</NativeSelectOption>
        </NativeSelect>
      </label>
    </header>
  )
}

function ModelContinuityNotice() {
  return (
    <aside className="model-continuity" aria-label="Model continuity">
      <strong>Same learning record, new model.</strong>
      <span>
        Earlier replies still name Claude Sonnet 4.5. The problem, draft, help, feedback, and
        solution visibility are unchanged.
      </span>
    </aside>
  )
}

function AttemptMessages() {
  return (
    <>
      <Message align="start">
        <MessageContent>
          <Badge variant="outline">{ORIGINAL_MODEL} · Yesterday</Badge>
          <p>{PROBLEM}</p>
        </MessageContent>
      </Message>
      <Message align="end">
        <MessageContent className="prototype-user-message">
          <p>{INITIAL_DRAFT}</p>
        </MessageContent>
      </Message>
      <Message align="start">
        <MessageContent>
          <Badge variant="outline">{ORIGINAL_MODEL} · Feedback</Badge>
          <p>{FEEDBACK} This was an assisted attempt because you used the replica-lag hint.</p>
        </MessageContent>
      </Message>
    </>
  )
}

function PreviousMessage({ scenario }: Pick<LearningVariantProps, 'scenario'>) {
  if (scenario === 'assisted') {
    return <AttemptMessages />
  }
  return (
    <Message align="start">
      <MessageContent>
        <Badge variant="outline">{ORIGINAL_MODEL} · Yesterday</Badge>
        <p>
          A leader can acknowledge a write before every replica applies it. If two reads go to
          different replicas, each response reflects that replica&apos;s current version.
        </p>
      </MessageContent>
    </Message>
  )
}

function ContinuedMessage({ model }: Pick<LearningVariantProps, 'model'>) {
  return (
    <Message align="start">
      <MessageContent>
        <Badge variant="outline">{model} · Continuing</Badge>
        <p>
          The key is not wall-clock order alone. Ask which replica served each read and whether that
          replica had applied v2; your practice record stays available alongside this explanation.
        </p>
      </MessageContent>
    </Message>
  )
}

function NewMessages({ messages, model }: Pick<LearningVariantProps, 'messages' | 'model'>) {
  return messages.map((message) => (
    <MessageGroup key={message.id}>
      <Message align="end">
        <MessageContent className="prototype-user-message">
          <p>{message.text}</p>
        </MessageContent>
      </Message>
      <Message align="start">
        <MessageContent>
          <Badge variant="outline">{model}</Badge>
          <p>
            We can continue from the same goal and learning record. Your unfinished problem and its
            help state have not changed.
          </p>
        </MessageContent>
      </Message>
    </MessageGroup>
  ))
}

function ConversationHistory({
  scenario,
  continued,
  messages,
  model,
}: Pick<LearningVariantProps, 'scenario' | 'continued' | 'messages' | 'model'>) {
  return (
    <MessageGroup className="prototype-messages" aria-label="Learning conversation">
      <PreviousMessage scenario={scenario} />
      {continued ? <ContinuedMessage model={model} /> : undefined}
      <NewMessages messages={messages} model={model} />
    </MessageGroup>
  )
}

function ChatComposer({ onSend }: Pick<LearningVariantProps, 'onSend'>) {
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const id = useId()
  const errorId = `${id}-error`
  return (
    <form
      className="prototype-composer"
      onSubmit={(event) => {
        event.preventDefault()
        if (!draft.trim()) {
          setError('Write a message first, or use the practice action above.')
          return
        }
        onSend(draft.trim())
        setDraft('')
        setError('')
      }}
    >
      <label htmlFor={id}>Continue the conversation</label>
      <Textarea
        id={id}
        value={draft}
        placeholder="Ask about replicas, or request a different kind of practice…"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        onChange={(event) => {
          setDraft(event.target.value)
          setError('')
        }}
      />
      {error ? (
        <p className="prototype-error" id={errorId} role="alert">
          {error}
        </p>
      ) : undefined}
      <Button type="submit" variant="secondary">
        Send message
      </Button>
    </form>
  )
}

export { ChatComposer, ConversationHistory, ModelContinuityNotice, WorkspaceHeader }
