import { Alert, AlertDescription, AlertTitle } from '@moko/ui/components/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@moko/ui/components/alert-dialog'
import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@moko/ui/components/dialog'
import { useRef, useState, type RefObject } from 'react'

type DeleteScope = 'topic' | 'all'
interface ArchivedConversation {
  id: string
  topic: string
  roadmap: string
  question: string
  answer: string
}
export const initialArchives = (): ArchivedConversation[] => [
  {
    id: 'retired-load-balancing',
    topic: 'Load balancing (removed Topic)',
    roadmap: 'System design',
    question: 'What happens if one server becomes unavailable?',
    answer:
      'A load balancer can stop routing new traffic to an unhealthy server. Existing requests may still fail, so the client’s retry behavior also matters. This is a retained, read-only demo conversation.',
  },
]

function DeleteConfirmation({
  open,
  title,
  all = false,
  onCancel,
  onDelete,
  returnFocus,
}: {
  open: boolean
  title: string
  all?: boolean
  onCancel: () => void
  onDelete: () => void
  returnFocus: RefObject<HTMLElement | null>
}) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={(value) => {
        if (!value) onCancel()
      }}
    >
      <AlertDialogContent finalFocus={returnFocus}>
        <AlertDialogTitle>
          {all ? 'Delete all my local conversations?' : `Delete ${title}?`}
        </AlertDialogTitle>
        <AlertDialogDescription>
          This removes{' '}
          {all
            ? 'all of your local transcripts and derived summaries'
            : 'this local transcript and its derived summaries'}
          . Any affected reply stops; late results cannot restore deleted history. Progress and
          Enrollment stay unchanged. Provider copies and backups are not erased. This prototype only
          deletes in-memory demo data.
        </AlertDialogDescription>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onCancel}>Keep conversation</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onDelete}>
            {all ? 'Delete all local conversations' : 'Delete local conversation'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function ConversationTools({
  topic,
  unsaved,
  onDelete,
}: {
  topic: string
  unsaved: boolean
  onDelete: (scope: DeleteScope) => void
}) {
  const [open, setOpen] = useState(false)
  const [scope, setScope] = useState<DeleteScope | null>(null)
  const manageButton = useRef<HTMLButtonElement>(null)
  return (
    <>
      <div className="history-state-row">
        <span>{unsaved ? 'Unsaved · demo' : 'Saved · simulated'} · local only</span>
        <Button ref={manageButton} variant="link" size="xs" onClick={() => setOpen(true)}>
          History & privacy
        </Button>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent finalFocus={scope ? false : manageButton}>
          <DialogTitle>History for {topic}</DialogTitle>
          <DialogDescription>
            One retained conversation per learner and Topic on this installation. No cloud history
            sync.
          </DialogDescription>
          <div className="dialog-copy">
            <p>
              The full transcript stays readable until you delete it. Summaries only shape model
              context; they never replace your visible history.
            </p>
            <p>
              Tutoring and summarization send selected content to your provider and may incur usage.
              Conversation text does not belong in routine logs.
            </p>
            <p>
              This is an in-memory preview. Reloading resets it; no actual local history is written.
            </p>
          </div>
          <Button
            variant="outline"
            onClick={() => {
              setOpen(false)
              setScope('topic')
            }}
          >
            Delete conversation
          </Button>
          <Button
            variant="destructive"
            onClick={() => {
              setOpen(false)
              setScope('all')
            }}
          >
            Delete all my local conversations
          </Button>
        </DialogContent>
      </Dialog>
      <DeleteConfirmation
        returnFocus={manageButton}
        open={scope !== null}
        all={scope === 'all'}
        title={topic}
        onCancel={() => setScope(null)}
        onDelete={() => {
          if (scope) onDelete(scope)
          setScope(null)
        }}
      />
    </>
  )
}

export function SavedConversations({
  archives,
  onDelete,
}: {
  archives: ArchivedConversation[]
  onDelete: (id: string) => void
}) {
  const [selected, setSelected] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const recoveryHeading = useRef<HTMLHeadingElement>(null)
  const archive = archives.find((item) => item.id === selected)
  return (
    <section className="saved-conversations" aria-label="Saved conversations">
      <h3 ref={recoveryHeading} tabIndex={-1}>
        Saved conversations
      </h3>
      <p>
        Retained history from removed Topics or roadmaps. Read and delete it here; unavailable
        grounding means no new tutoring.
      </p>
      {archives.length === 0 ? (
        <p className="saved-empty">No saved conversations from removed Topics.</p>
      ) : archive ? (
        <div className="saved-transcript">
          <Button variant="link" size="xs" onClick={() => setSelected(null)}>
            ← Saved conversations
          </Button>
          <h4>{archive.topic}</h4>
          <span>{archive.roadmap} · last-known names</span>
          <Badge variant="outline">Read-only</Badge>
          <p>
            <strong>You:</strong> {archive.question}
          </p>
          <p>
            <strong>Moko · simulated tutor:</strong> {archive.answer}
          </p>
          <p className="turn-attribution">
            Anthropic · Personal · Claude Sonnet · saved demo attempt
          </p>
          <Button variant="destructive" onClick={() => setDeleting(true)}>
            Delete saved conversation
          </Button>
          <DeleteConfirmation
            returnFocus={recoveryHeading}
            open={deleting}
            title={archive.topic}
            onCancel={() => setDeleting(false)}
            onDelete={() => {
              onDelete(archive.id)
              setSelected(null)
              setDeleting(false)
            }}
          />
        </div>
      ) : (
        <ul>
          {archives.map((item) => (
            <li key={item.id}>
              <Button variant="outline" onClick={() => setSelected(item.id)}>
                {item.topic} →
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function RecoveryNotices({
  scenario,
  onRecover,
}: {
  scenario: string
  onRecover: () => void
}) {
  if (scenario === 'history-summarized')
    return (
      <Alert className="recovery-notice" role="status">
        <AlertTitle>Older history summarized for this reply</AlertTitle>
        <AlertDescription>
          Your full transcript is unchanged. The model receives a bounded summary plus recent
          completed exchanges, not perfect recall of every turn. Interrupted answers are excluded.
        </AlertDescription>
      </Alert>
    )
  if (scenario === 'content-changed')
    return (
      <Alert className="recovery-notice" role="status">
        <AlertTitle>Topic content changed</AlertTitle>
        <AlertDescription>
          Earlier replies used an older revision. Future attempts use current Topic content; an
          already-running reply keeps its original revision.
        </AlertDescription>
        <Button variant="ghost" size="xs" onClick={onRecover}>
          Dismiss content notice
        </Button>
      </Alert>
    )
  if (scenario === 'history-unsaved')
    return (
      <Alert className="recovery-notice" variant="destructive">
        <AlertTitle>Local history save failed · response interrupted</AlertTitle>
        <AlertDescription>
          The currently visible reply is unsaved and may be lost on restart. Generation is stopped.
          If saving the submitted question fails, no provider request is sent. This is a simulated
          storage failure.
        </AlertDescription>
        <div className="unsaved-reply">
          <Badge variant="destructive">Unsaved partial answer</Badge>
          <p>A cached copy may still hold the previous price while…</p>
        </div>
        <Button variant="outline" size="sm" onClick={onRecover}>
          Retry local save
        </Button>
      </Alert>
    )
  if (scenario === 'context-error')
    return (
      <Alert className="recovery-notice" variant="destructive">
        <AlertTitle>This model cannot fit the required context</AlertTitle>
        <AlertDescription>
          Nothing was sent. Essential Topic content will not be silently omitted, and the model will
          not switch automatically. Retry the context check, select another model, or delete this
          conversation through History & privacy.
        </AlertDescription>
        <Button variant="outline" size="sm" onClick={onRecover}>
          Retry context check
        </Button>
      </Alert>
    )
  return null
}
