import { Button } from '@moko/ui/components/button'
import { Card, CardContent } from '@moko/ui/components/card'
import { Checkbox } from '@moko/ui/components/checkbox'
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@moko/ui/components/field'
import { Input } from '@moko/ui/components/input'
import { Textarea } from '@moko/ui/components/textarea'
import { type ReactNode, useId, useState } from 'react'

import { diagnosis, incident, standalone, suggestedPath } from './project-example'
import type { Project, Source } from './project-example'

function ProjectDisclosure({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <Card size="sm">
      <CardContent>
        <details className="open:space-y-3">
          <summary className="cursor-pointer font-medium">{title}</summary>
          {children}
        </details>
      </CardContent>
    </Card>
  )
}

function SetupProject({
  fromChat,
  desktop = false,
  onCreate,
  onCancel,
}: {
  fromChat: string | null
  desktop?: boolean
  onCreate: (
    goal: string,
    path: string,
    includedChat: string | null,
    options?: { title: string; sources: Source[] },
  ) => void
  onCancel: () => void
}) {
  const id = useId()
  const [goal, setGoal] = useState(fromChat === standalone ? diagnosis : '')
  const [path, setPath] = useState<string | null>(null)
  const [review, setReview] = useState(false)
  const [includesChat, setIncludesChat] = useState(false)
  const [projectName, setProjectName] = useState(fromChat === standalone ? 'Stale reads' : '')
  const [sourceName, setSourceName] = useState('')
  const [sourceText, setSourceText] = useState('')

  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (!goal.trim() || (desktop && !projectName.trim())) return
        if (!review) {
          setReview(true)
          return
        }
        onCreate(
          goal.trim(),
          path ?? suggestedPath(goal.trim()),
          includesChat ? fromChat : null,
          desktop
            ? {
                title: projectName.trim(),
                sources: sourceText.trim()
                  ? [
                      {
                        title: sourceName.trim() || 'Pasted notes',
                        kind: 'Pasted text',
                        text: sourceText.trim(),
                      },
                    ]
                  : [],
              }
            : undefined,
        )
      }}
    >
      {!desktop && <h1 tabIndex={-1}>{review ? 'Review your Project' : 'Start a Project'}</h1>}
      {desktop && (
        <Field>
          <FieldLabel htmlFor={`${id}-name`}>Project name</FieldLabel>
          <Input
            id={`${id}-name`}
            name="project-name"
            required
            pattern={'.*\\S.*'}
            value={projectName}
            placeholder="Stale reads"
            onChange={(event) => setProjectName(event.target.value)}
            className="h-9 rounded-lg border-muted-foreground"
          />
        </Field>
      )}
      <Field>
        <FieldLabel htmlFor={`${id}-goal`}>Learning goal</FieldLabel>
        <Textarea
          id={`${id}-goal`}
          required
          name="goal"
          value={goal}
          placeholder={diagnosis}
          onChange={(event) => setGoal(event.target.value)}
          onBlur={() => setGoal((value) => value.trim())}
        />
      </Field>
      {fromChat && (
        <Card size="sm">
          <CardContent>
            <Field orientation="horizontal">
              <Checkbox
                id={`${id}-include`}
                checked={includesChat}
                onCheckedChange={setIncludesChat}
                aria-describedby={`${id}-include-description`}
              />
              <FieldContent>
                <FieldLabel htmlFor={`${id}-include`}>Include “{fromChat}”</FieldLabel>
                <FieldDescription id={`${id}-include-description`}>
                  {includesChat
                    ? 'This chat and its learning history move into the Project. Its materials stay in the chat until you add them as Project sources.'
                    : 'This chat stays standalone. The Project starts with a new chat.'}
                </FieldDescription>
              </FieldContent>
            </Field>
          </CardContent>
        </Card>
      )}
      {desktop && (
        <details className="rounded-lg border p-3 open:space-y-3">
          <summary className="cursor-pointer font-medium">
            Sources <span className="text-secondary-foreground">· Optional</span>
          </summary>
          <p className="text-secondary-foreground">
            Paste notes now, or add a source after creating the Project.
          </p>
          <Field>
            <FieldLabel htmlFor={`${id}-source-name`}>Source name</FieldLabel>
            <Input
              id={`${id}-source-name`}
              value={sourceName}
              onChange={(event) => setSourceName(event.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-source-text`}>Source text</FieldLabel>
            <Textarea
              id={`${id}-source-text`}
              value={sourceText}
              onChange={(event) => setSourceText(event.target.value)}
            />
          </Field>
        </details>
      )}
      {review && (
        <Card size="sm">
          <CardContent className="grid gap-3">
            <Field>
              <FieldLabel htmlFor={`${id}-path`}>
                Suggested path <span className="text-muted-foreground">Optional</span>
              </FieldLabel>
              <Textarea
                id={`${id}-path`}
                value={path ?? suggestedPath(goal.trim())}
                onChange={(event) => setPath(event.target.value)}
              />
            </Field>
            <p>
              <strong>Suggested next step:</strong> Bring one concrete example into the first chat.
            </p>
            <div>
              <Button type="button" variant="outline" onClick={() => setPath('')}>
                Skip suggested path
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
      <div
        className={
          desktop
            ? 'flex flex-wrap items-center justify-end gap-2'
            : 'flex flex-wrap items-center gap-2'
        }
      >
        {desktop && (
          <Button type="button" variant="ghost" className="rounded-lg" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" className={desktop ? 'rounded-lg' : undefined}>
          {review ? 'Create Project & open chat' : 'Draft a plan'}
        </Button>
        {!desktop && (
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  )
}

function GoalAndPath({
  project,
  update,
}: {
  project: Project
  update: (change: Partial<Project>) => void
}) {
  const id = useId()
  const [goal, setGoal] = useState(project.goal)
  const [path, setPath] = useState(project.proposal ?? project.path)
  return (
    <div className="grid gap-3">
      <form
        onSubmit={(event) => {
          event.preventDefault()
          const next = goal.trim()
          if (!next || next === project.goal) return
          const proposal = suggestedPath(next)
          update({ goal: next, proposal })
          setPath(proposal)
        }}
      >
        <Card size="sm">
          <CardContent className="grid gap-3">
            <Field>
              <FieldLabel htmlFor={`${id}-goal`}>Learning goal</FieldLabel>
              <Textarea
                id={`${id}-goal`}
                aria-describedby={`${id}-goal-description`}
                required
                value={goal}
                onChange={(event) => setGoal(event.target.value)}
              />
              <FieldDescription id={`${id}-goal-description`}>
                Changing the goal keeps chats and practice history. Focus rechecks what applies to
                the new goal.
              </FieldDescription>
            </Field>
            <div>
              <Button
                type="submit"
                variant="outline"
                disabled={!goal.trim() || project.goal === goal.trim()}
              >
                Save goal
              </Button>
            </div>
          </CardContent>
        </Card>
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          update({ path: path.trim(), proposal: null })
        }}
      >
        <Card size="sm">
          <CardContent className="grid gap-3">
            <Field>
              <FieldLabel htmlFor={`${id}-path`}>
                {project.proposal ? 'Proposed path update' : 'Suggested path'}
              </FieldLabel>
              <Textarea
                id={`${id}-path`}
                aria-describedby={project.proposal ? `${id}-path-description` : undefined}
                value={path}
                onChange={(event) => setPath(event.target.value)}
                placeholder="No path set"
              />
              {project.proposal && (
                <FieldDescription id={`${id}-path-description`}>
                  The current path stays in place until you use this update.
                </FieldDescription>
              )}
            </Field>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" variant="outline">
                {project.proposal ? 'Use updated path' : 'Save path'}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  if (project.proposal) {
                    update({ proposal: null })
                    setPath(project.path)
                  } else {
                    update({ path: '' })
                    setPath('')
                  }
                }}
              >
                {project.proposal ? 'Keep current path' : 'Skip path'}
              </Button>
            </div>
          </CardContent>
        </Card>
      </form>
    </div>
  )
}

function ProjectSources({
  project,
  addSource,
}: {
  project: Project
  addSource: (source: Source) => void
}) {
  const id = useId()
  const [adding, setAdding] = useState(false)
  const [status, setStatus] = useState('')
  return (
    <div className="grid gap-3">
      <p>
        Project sources are available to every chat and practice activity in this Project. Relevant
        excerpts can be sent to the selected model.
      </p>
      <p className="text-xs text-muted-foreground">
        Supported in the proposed app: pasted text, local text and Markdown, PDFs (including scans),
        and public links. This prototype adds pasted text only.
      </p>
      {project.sources.length === 0 && <p>No Project sources yet.</p>}
      {project.sources.map((source, index) => (
        <ProjectDisclosure
          key={index}
          title={
            <>
              {source.title} <span className="text-muted-foreground">· {source.kind}</span>
            </>
          }
        >
          <p>{source.text}</p>
        </ProjectDisclosure>
      ))}
      {!adding ? (
        <div>
          <Button variant="outline" onClick={() => setAdding(true)}>
            Add pasted text
          </Button>
        </div>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            const data = new FormData(event.currentTarget)
            const title = String(data.get('title')).trim()
            const text = String(data.get('text')).trim()
            if (!title || !text) {
              setStatus('Enter a source name and paste the text first.')
              return
            }
            addSource({ title, kind: 'Pasted text', text })
            setStatus(`Added ${title} to Project sources.`)
            event.currentTarget.reset()
            event.currentTarget.querySelector<HTMLElement>('input')?.focus()
          }}
        >
          <Card size="sm">
            <CardContent className="grid gap-3">
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor={`${id}-title`}>Source name</FieldLabel>
                  <Input id={`${id}-title`} autoFocus name="title" required />
                </Field>
                <Field>
                  <FieldLabel htmlFor={`${id}-text`}>Source text</FieldLabel>
                  <Textarea id={`${id}-text`} name="text" required />
                </Field>
              </FieldGroup>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit">Add to Project sources</Button>
                <Button type="button" variant="outline" onClick={() => setAdding(false)}>
                  Done
                </Button>
              </div>
            </CardContent>
          </Card>
        </form>
      )}
      <p role="status">{status}</p>
    </div>
  )
}

const chatSource = { title: 'Incident excerpt from chat', kind: 'Pasted text', text: incident }

export { GoalAndPath, ProjectDisclosure, ProjectSources, SetupProject, chatSource }
