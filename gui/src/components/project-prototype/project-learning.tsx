import { Alert, AlertDescription, AlertTitle } from '@moko/ui/components/alert'
import { Bubble, BubbleContent } from '@moko/ui/components/bubble'
import { Button } from '@moko/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@moko/ui/components/card'
import { Field, FieldDescription, FieldLabel } from '@moko/ui/components/field'
import { Message, MessageContent, MessageGroup } from '@moko/ui/components/message'
import { Textarea } from '@moko/ui/components/textarea'
import { useId } from 'react'

import {
  attempts,
  desktopChatExcerpts,
  diagnosis,
  incident,
  mitigation,
  standalone,
} from './project-example'
import type { Project } from './project-example'

const problem =
  'The leader acknowledges your write. A read pinned to replica B still returns the old value. Why can that happen?'
const hint = 'Compare when the leader acknowledges the write with when B applies it.'
const solution =
  'Pinning keeps requests on one replica, but B can still be behind the leader. To guarantee read-your-writes, read from a replica that has applied at least your write, or route the read to the leader.'

interface Practice {
  response: string
  hinted: boolean
  revealed: boolean
  submitted: boolean
}

function FocusReturn({
  project,
  practice,
  openChat,
  openPractice,
}: {
  project: Project
  practice?: Practice
  openChat: (title?: string) => void
  openPractice: () => void
}) {
  const diagnosticGoal = project.goal === diagnosis
  const mitigationGoal = project.goal === mitigation
  const exampleEvidence = project.example && (diagnosticGoal || mitigationGoal)
  const resumes = diagnosticGoal && practice && !practice.revealed && !practice.submitted
  return (
    <section className="grid gap-3" aria-label="Project return">
      <p className="text-xs font-medium text-muted-foreground">Focus · {project.title}</p>
      <h1 tabIndex={-1}>Pick up where you left off</h1>
      <p>{project.goal}</p>
      {exampleEvidence ? (
        <Card size="sm">
          <CardHeader>
            <CardTitle>
              <h2>{mitigationGoal ? 'Groundwork for this goal' : 'What you’ve demonstrated'}</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            <ul className="list-disc ps-5">
              <li>
                <Button
                  variant="link"
                  className="inline h-auto whitespace-normal p-0 text-start underline"
                  onClick={() => openChat(attempts[0].title)}
                >
                  Diagnosed replica lag
                </Button>{' '}
                with a hint.
              </li>
              <li>
                <Button
                  variant="link"
                  className="inline h-auto whitespace-normal p-0 text-start underline"
                  onClick={() => openChat(attempts[1].title)}
                >
                  Explained why a read went backward
                </Button>{' '}
                independently.
              </li>
            </ul>
            {mitigationGoal && (
              <p>
                Those attempts do not establish that you can choose a mitigation. In{' '}
                <Button
                  variant="link"
                  className="inline h-auto whitespace-normal p-0 text-start underline"
                  onClick={() => openChat(attempts[2].title)}
                >
                  Compare read guarantees
                </Button>
                , you treated staying on one replica as a guarantee that you’d see your write.
              </p>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card size="sm">
          <CardHeader>
            <CardTitle>
              <h2>No demonstrated progress toward this goal yet</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {project.includedChat
              ? 'Your standalone discussion is here for context. Reading an explanation is not an attempt.'
              : 'Your chats stay available when a goal changes. Only evidence relevant to this goal belongs in the recap.'}
          </CardContent>
        </Card>
      )}
      <div className="grid gap-3">
        <p className="text-xs font-medium text-muted-foreground">Suggested next step · Optional</p>
        {project.example && mitigationGoal ? (
          <div>
            <Button onClick={() => openChat(attempts[2].title)}>Discuss read-your-writes</Button>
          </div>
        ) : exampleEvidence && !(practice?.revealed || practice?.submitted) ? (
          <div>
            <Button onClick={openPractice}>
              {resumes ? 'Resume unfinished problem' : 'Try a fresh variation'}
            </Button>
          </div>
        ) : (
          <div>
            <Button onClick={() => openChat()}>Continue in chat</Button>
          </div>
        )}
      </div>
    </section>
  )
}

function PracticeEditor({
  practice,
  update,
  back,
  sendToChat,
}: {
  practice: Practice
  update: (change: Partial<Practice>) => void
  back: () => void
  sendToChat: () => void
}) {
  const responseId = useId()
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (!practice.response.trim()) return
        update({ submitted: true })
        sendToChat()
      }}
    >
      <p className="text-xs font-medium text-muted-foreground">Focus · Practice</p>
      <h1 tabIndex={-1}>A pinned read still returns v1</h1>
      <p>{problem}</p>
      <Field>
        <FieldLabel htmlFor={responseId}>Your response</FieldLabel>
        <Textarea
          id={responseId}
          aria-describedby={practice.hinted ? `${responseId}-hint` : undefined}
          required
          value={practice.response}
          onChange={(event) => update({ response: event.target.value })}
        />
        {practice.hinted && (
          <FieldDescription id={`${responseId}-hint`}>
            {hint} This attempt will be recorded as assisted.
          </FieldDescription>
        )}
      </Field>
      {practice.revealed ? (
        <p>{solution}</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit">Submit for feedback</Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              update({ hinted: true })
              sendToChat()
            }}
          >
            Get a hint in chat
          </Button>
          <Button type="button" variant="outline" onClick={() => update({ revealed: true })}>
            Show solution
          </Button>
        </div>
      )}
      <div>
        <Button type="button" variant="outline" onClick={back}>
          Back to Focus
        </Button>
      </div>
    </form>
  )
}

function LearnerMessage({ text }: { text: string }) {
  return (
    <Message align="end">
      <MessageContent>
        <Bubble variant="muted">
          <BubbleContent className="rounded-md">{text}</BubbleContent>
        </Bubble>
      </MessageContent>
    </Message>
  )
}

function ProjectConversation({
  title,
  practice,
  lines,
  send,
  addExcerpt,
  excerptAdded,
}: {
  title: string
  practice?: Practice
  lines: string[]
  send: (text: string) => void
  addExcerpt?: () => void
  excerptAdded?: boolean
}) {
  const messageId = useId()
  const attempt = attempts.find((entry) => entry.title === title)
  return (
    <div className="grid gap-3">
      <h1 tabIndex={-1}>{title}</h1>
      <MessageGroup aria-label="Conversation">
        {title === standalone && (
          <>
            <LearnerMessage text={incident} />
            <Message align="start">
              <MessageContent>
                <p>
                  The write was acknowledged before replica B applied it. A later read can still see
                  an earlier version if it goes to a replica that’s behind.
                </p>
              </MessageContent>
            </Message>
          </>
        )}
        {desktopChatExcerpts[title] && (
          <Message align="start">
            <MessageContent>
              <p>{desktopChatExcerpts[title]}</p>
            </MessageContent>
          </Message>
        )}
        {attempt && (
          <>
            <Message align="start">
              <MessageContent>
                <p>{attempt.problem}</p>
                <p>{attempt.help}</p>
              </MessageContent>
            </Message>
            <LearnerMessage text={attempt.response} />
            <Message align="start">
              <MessageContent>
                <strong>{attempt.label} · Feedback</strong>
                <p>{attempt.feedback}</p>
              </MessageContent>
            </Message>
          </>
        )}
        {practice && (
          <>
            <Message align="start">
              <MessageContent>
                <p>{problem}</p>
                {practice.hinted && <p>Hint: {hint}</p>}
              </MessageContent>
            </Message>
            {practice.submitted && (
              <>
                <LearnerMessage text={practice.response} />
                <Message align="start">
                  <MessageContent>
                    <strong>
                      {practice.hinted ? 'Assisted' : 'Independent'} attempt · Feedback
                    </strong>
                    <p>Compare your reasoning with the example: {solution}</p>
                  </MessageContent>
                </Message>
              </>
            )}
          </>
        )}
        {lines.map((line, index) => (
          <LearnerMessage key={index} text={line} />
        ))}
      </MessageGroup>
      {title === standalone && (
        <Alert role="note" className="gap-2 rounded-lg">
          <AlertTitle>Incident excerpt</AlertTitle>
          <AlertDescription>
            {excerptAdded ? 'Added as a Project source' : 'Only available in this chat'}
          </AlertDescription>
          {addExcerpt && !excerptAdded && (
            <div>
              <Button variant="outline" onClick={addExcerpt}>
                Add excerpt to Project sources
              </Button>
            </div>
          )}
        </Alert>
      )}
      <form
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          const text = String(new FormData(event.currentTarget).get('message')).trim()
          if (!text) return
          send(text)
          event.currentTarget.reset()
        }}
      >
        <Field>
          <FieldLabel htmlFor={messageId}>Message</FieldLabel>
          <Textarea
            id={messageId}
            aria-describedby={`${messageId}-description`}
            name="message"
            required
            placeholder="Ask a follow-up question"
          />
          <FieldDescription id={`${messageId}-description`}>
            Messages stay in this preview. No model is contacted.
          </FieldDescription>
        </Field>
        <div>
          <Button type="submit" variant="outline">
            Send message
          </Button>
        </div>
      </form>
    </div>
  )
}

export { FocusReturn, PracticeEditor, ProjectConversation }
export type { Practice }
