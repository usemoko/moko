import { Button } from '@moko/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@moko/ui/components/dialog'
import { Field, FieldDescription, FieldLabel } from '@moko/ui/components/field'
import { Input } from '@moko/ui/components/input'
import { RadioGroup, RadioGroupItem } from '@moko/ui/components/radio-group'
import { Textarea } from '@moko/ui/components/textarea'
import { useId, useState } from 'react'

import type { Project, ProjectDraftRequest, ProjectPlan } from '../lib/chat'

interface ProjectDialogProps {
  project?: Project
  includeFromChat?: { id: string; title: string }
  onClose: () => void
  onDraft: (input: ProjectDraftRequest) => Promise<ProjectPlan>
  onSave: (
    plan: ProjectPlan,
    options?: { includeChatId?: string; simplePath?: boolean },
  ) => Promise<void>
}

function pathToText(path: string[]): string {
  return path.join('\n')
}

function textToPath(text: string): string[] {
  return text
    .split('\n')
    .map((step) => step.trim())
    .filter((step) => step.length > 0)
}

function ProjectDialog({ project, includeFromChat, onClose, onDraft, onSave }: ProjectDialogProps) {
  const id = useId()
  const editing = project !== undefined

  const [stage, setStage] = useState<'goal' | 'review'>(editing ? 'review' : 'goal')
  const [title, setTitle] = useState(project?.title ?? '')
  const [goal, setGoal] = useState(project?.goal ?? '')
  const [pathText, setPathText] = useState(project ? pathToText(project.path) : '')
  const [nextStep, setNextStep] = useState(project?.nextStep ?? '')
  const [beforeSuggestion, setBeforeSuggestion] = useState<
    { path: string; nextStep: string } | undefined
  >()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>()
  const [includeChoice, setIncludeChoice] = useState<'include' | 'exclude' | undefined>()
  const [simplePath, setSimplePath] = useState(false)
  const hasDirection = project?.graph !== undefined
  const showPath = !hasDirection || simplePath

  const goalTrimmed = goal.trim()
  const titleTrimmed = title.trim()
  const canDraft = goalTrimmed.length > 0 && !busy
  const includeReady = includeFromChat === undefined || includeChoice !== undefined
  const canSave = goalTrimmed.length > 0 && titleTrimmed.length > 0 && includeReady && !busy
  const goalChanged = editing && goalTrimmed !== project.goal.trim()
  const suggestionPending = beforeSuggestion !== undefined

  async function runDraft(fromReview: boolean) {
    if (!canDraft) {
      return
    }
    setBusy(true)
    setError(undefined)
    try {
      const input: ProjectDraftRequest =
        titleTrimmed.length > 0 ? { goal: goalTrimmed, title: titleTrimmed } : { goal: goalTrimmed }
      const plan = await onDraft(input)
      if (fromReview) {
        setBeforeSuggestion({ path: pathText, nextStep })
        setPathText(pathToText(plan.path))
        setNextStep(plan.nextStep ?? '')
      } else {
        setTitle(plan.title)
        setGoal(plan.goal)
        setPathText(pathToText(plan.path))
        setNextStep(plan.nextStep ?? '')
        setBeforeSuggestion(undefined)
        setStage('review')
      }
    } catch (error_) {
      setError(error_ instanceof Error ? error_.message : String(error_))
    } finally {
      setBusy(false)
    }
  }

  async function runSave() {
    if (!canSave) {
      return
    }
    setBusy(true)
    setError(undefined)
    try {
      const options =
        includeFromChat !== undefined && includeChoice === 'include'
          ? { includeChatId: includeFromChat.id }
          : hasDirection && simplePath
            ? { simplePath: true }
            : undefined
      await onSave(
        {
          title: titleTrimmed,
          goal: goalTrimmed,
          path: textToPath(pathText),
          nextStep: nextStep.trim().length > 0 ? nextStep.trim() : null,
        },
        options,
      )
    } catch (error_) {
      setError(error_ instanceof Error ? error_.message : String(error_))
      setBusy(false)
    }
  }

  function skipSuggestion() {
    if (beforeSuggestion !== undefined) {
      setPathText(beforeSuggestion.path)
      setNextStep(beforeSuggestion.nextStep)
      setBeforeSuggestion(undefined)
      return
    }
    setPathText('')
  }

  function clearPath() {
    setPathText('')
    setBeforeSuggestion(undefined)
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) {
          onClose()
        }
      }}
    >
      <DialogContent className="sm:max-w-md" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>{editing ? 'Goal & path' : 'Create Project'}</DialogTitle>
        </DialogHeader>

        {stage === 'goal' ? (
          <form
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault()
              void runDraft(false)
            }}
          >
            <Field>
              <FieldLabel htmlFor={`${id}-title`}>Project name (optional)</FieldLabel>
              <Input
                id={`${id}-title`}
                name="title"
                value={title}
                placeholder="Optional — drafted from your goal"
                disabled={busy}
                onChange={(event) => setTitle(event.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-goal`}>Learning goal (required)</FieldLabel>
              <Textarea
                id={`${id}-goal`}
                name="goal"
                required
                value={goal}
                placeholder="What do you want to learn?"
                disabled={busy}
                onChange={(event) => setGoal(event.target.value)}
              />
            </Field>
            {error ? (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            ) : undefined}
            <DialogFooter>
              <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={!canDraft}>
                Draft a plan
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <form
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault()
              void runSave()
            }}
          >
            <Field>
              <FieldLabel htmlFor={`${id}-title`}>Project name (optional)</FieldLabel>
              <Input
                id={`${id}-title`}
                name="title"
                required
                value={title}
                disabled={busy}
                onChange={(event) => setTitle(event.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-goal`}>Learning goal (required)</FieldLabel>
              <Textarea
                id={`${id}-goal`}
                name="goal"
                required
                value={goal}
                disabled={busy}
                aria-describedby={editing ? `${id}-goal-hint` : undefined}
                onChange={(event) => setGoal(event.target.value)}
              />
              {editing ? (
                <FieldDescription id={`${id}-goal-hint`}>
                  Changing the goal keeps chats and learning evidence. Path updates use this goal
                  text.
                </FieldDescription>
              ) : undefined}
            </Field>

            {includeFromChat === undefined ? undefined : (
              <fieldset className="grid gap-2">
                <legend className="text-ui">This chat</legend>
                <p className="text-ui text-muted-foreground">
                  Include “
                  {includeFromChat.title.trim().length > 0
                    ? includeFromChat.title
                    : 'Untitled chat'}
                  ” in the Project? Included chats keep practice and attempts; chat-shared material
                  does not become a Project source.
                </p>
                <RadioGroup
                  value={includeChoice ?? null}
                  disabled={busy}
                  onValueChange={(value) => setIncludeChoice(value as 'include' | 'exclude')}
                >
                  <label className="flex items-center gap-2 text-ui">
                    <RadioGroupItem value="include" />
                    Include this chat
                  </label>
                  <label className="flex items-center gap-2 text-ui">
                    <RadioGroupItem value="exclude" />
                    Start without this chat
                  </label>
                </RadioGroup>
                {includeChoice === undefined ? (
                  <p className="text-ui text-muted-foreground">
                    Choose whether to include the chat before creating.
                  </p>
                ) : undefined}
              </fieldset>
            )}

            {showPath ? undefined : (
              <Field>
                <FieldLabel>Direction</FieldLabel>
                <FieldDescription>
                  {project?.graph?.milestones.length} milestones toward this goal. Ask the tutor to
                  add or rewire milestones.
                </FieldDescription>
                <div>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => setSimplePath(true)}
                  >
                    Use a simple path instead
                  </Button>
                </div>
              </Field>
            )}
            {showPath ? (
              <>
                <Field>
                  <FieldLabel htmlFor={`${id}-path`}>
                    {suggestionPending ? 'Suggested path update' : 'Suggested path'}{' '}
                    <span className="text-muted-foreground">Optional</span>
                  </FieldLabel>
                  <Textarea
                    id={`${id}-path`}
                    name="path"
                    value={pathText}
                    placeholder={
                      hasDirection
                        ? 'One step per line — leave empty to restore your last simple path'
                        : 'One step per line — leave empty to start chatting without a path'
                    }
                    disabled={busy}
                    aria-describedby={suggestionPending ? `${id}-path-hint` : undefined}
                    onChange={(event) => setPathText(event.target.value)}
                  />
                  {suggestionPending ? (
                    <FieldDescription id={`${id}-path-hint`}>
                      Drafted from your edited goal. Edit freely, accept by saving, or skip to keep
                      the previous path and next step.
                    </FieldDescription>
                  ) : undefined}
                </Field>
                <Field>
                  <FieldLabel htmlFor={`${id}-next`}>
                    Suggested next step <span className="text-muted-foreground">Optional</span>
                  </FieldLabel>
                  <Textarea
                    id={`${id}-next`}
                    name="nextStep"
                    value={nextStep}
                    disabled={busy}
                    onChange={(event) => setNextStep(event.target.value)}
                  />
                </Field>
                <div className="flex flex-wrap gap-2">
                  {editing ? (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={!goalChanged || busy || goalTrimmed.length === 0}
                      onClick={() => void runDraft(true)}
                    >
                      Suggest path update
                    </Button>
                  ) : undefined}
                  <Button type="button" variant="outline" disabled={busy} onClick={skipSuggestion}>
                    {suggestionPending ? 'Keep current path' : 'Skip suggested path'}
                  </Button>
                  <Button type="button" variant="outline" disabled={busy} onClick={clearPath}>
                    Clear path
                  </Button>
                </div>
              </>
            ) : undefined}
            {error ? (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            ) : undefined}
            <DialogFooter>
              <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={!canSave}>
                {editing ? 'Save' : 'Create Project'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

export { ProjectDialog }
export type { ProjectDialogProps }
