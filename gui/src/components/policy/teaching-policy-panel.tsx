import type { TeachingDialId, TeachingDialLevel } from '@moko/agent-contract'
import type {
  TagChangeResult,
  TagMergeConflict,
  TeachingPolicyView as PolicyView,
} from '@moko/agent-contract/teaching-policy'
import { Spinner } from '@moko/ui/components/spinner'
import { useCallback, useEffect, useState } from 'react'

import type { Project } from '../../lib/chat'
import {
  getTeachingPolicy,
  mergePolicyTags,
  removePolicyOverride,
  renamePolicyTag,
  setPolicyOverride,
} from '../../lib/teaching-policy'
import type { PolicyScopeRef } from '../../lib/teaching-policy'
import { useWorkspace } from '../../lib/workspace'
import { ContextPanel } from '../context-panel'
import { Frontier } from '../focus/path-frontier'
import { ProjectIndependence } from '../focus/project-independence'
import { ProjectPath } from '../focus/project-path'
import { TeachingPolicyView } from './teaching-policy-view'

interface TeachingPolicyPanelProps {
  scope: PolicyScopeRef
  open: boolean
  onClose: () => void
  refreshKey?: number
  project?: Project
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function ProjectProgress({ project }: { project: Project }) {
  const { openProjectDialog } = useWorkspace()
  const onEdit = () => openProjectDialog(project)
  return (
    <div className="mb-6 flex flex-col gap-6">
      {project.graph === undefined ? (
        <ProjectPath project={project} onEdit={onEdit} />
      ) : (
        <Frontier project={project} onEdit={onEdit} />
      )}
      <ProjectIndependence projectId={project.id} />
    </div>
  )
}

function TeachingPolicyPanel({
  scope,
  open,
  onClose,
  refreshKey = 0,
  project,
}: TeachingPolicyPanelProps) {
  const kind = scope.kind
  const scopeId = scope.kind === 'chat' ? scope.chatId : scope.projectId
  const [view, setView] = useState<PolicyView | undefined>(undefined)
  const [conflicts, setConflicts] = useState<TagMergeConflict[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)

  useEffect(() => {
    if (!open) return
    let current = true
    getTeachingPolicy(kind === 'chat' ? { kind, chatId: scopeId } : { kind, projectId: scopeId })
      .then((next) => {
        if (current) setView(next)
      })
      .catch((err: unknown) => {
        if (current) setError(messageOf(err))
      })
    return () => {
      current = false
    }
  }, [kind, scopeId, open, refreshKey])

  const run = useCallback((action: () => Promise<PolicyView | TagChangeResult>) => {
    setBusy(true)
    setError(undefined)
    action()
      .then((result) => {
        if ('policy' in result) {
          setView(result.policy)
          setConflicts(result.conflicts)
        } else {
          setView(result)
          setConflicts([])
        }
      })
      .catch((err: unknown) => setError(messageOf(err)))
      .finally(() => setBusy(false))
  }, [])

  const handleSet = (dial: TeachingDialId, level: TeachingDialLevel): void =>
    run(() => setPolicyOverride(scope, { dial, level }))
  const handleRemove = (dial: TeachingDialId): void => run(() => removePolicyOverride(scope, dial))
  const handleRename = (from: string, to: string): void =>
    run(() => renamePolicyTag(scope, from, to))
  const handleMerge = (from: string, into: string): void =>
    run(() => mergePolicyTags(scope, from, into))

  return (
    <ContextPanel open={open} title="Teaching" onClose={onClose}>
      {project === undefined ? undefined : <ProjectProgress project={project} />}
      {view === undefined ? (
        error === undefined ? (
          <p className="flex items-center gap-2 text-meta" aria-busy="true">
            <Spinner /> Loading teaching policy…
          </p>
        ) : (
          <p role="alert" className="text-meta text-destructive">
            {error}
          </p>
        )
      ) : (
        <TeachingPolicyView
          view={view}
          conflicts={conflicts}
          busy={busy}
          error={error}
          onSetOverride={handleSet}
          onRemoveOverride={handleRemove}
          onRenameTag={handleRename}
          onMergeTags={handleMerge}
        />
      )}
    </ContextPanel>
  )
}

export { TeachingPolicyPanel }
