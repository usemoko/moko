import { ProjectIndependenceResponse } from '@moko/agent-contract/independence'
import type { ProjectIndependence } from '@moko/agent-contract/independence'
import { useEffect, useState } from 'react'

import { agentClient, sidecarError } from '../../lib/agent-client'

async function loadProjectIndependence(projectId: string): Promise<ProjectIndependence> {
  const response = await agentClient.projects[':projectId'].independence.$get({
    param: { projectId },
  })
  if (!response.ok) throw await sidecarError(response)
  return ProjectIndependenceResponse.assert(await response.json()).independence
}

type IndependenceState =
  | { status: 'loading' }
  | { status: 'ready'; data: ProjectIndependence }
  | { status: 'error'; error: string }

function useProjectIndependence(projectId: string): IndependenceState {
  const [state, setState] = useState<IndependenceState & { forProjectId: string }>({
    status: 'loading',
    forProjectId: projectId,
  })

  useEffect(() => {
    let cancelled = false
    loadProjectIndependence(projectId).then(
      (data) => {
        if (!cancelled) setState({ status: 'ready', data, forProjectId: projectId })
      },
      (error_: unknown) => {
        if (cancelled) return
        const error = error_ instanceof Error ? error_.message : String(error_)
        setState({ status: 'error', error, forProjectId: projectId })
      },
    )
    return () => {
      cancelled = true
    }
  }, [projectId])

  return state.forProjectId === projectId ? state : { status: 'loading' }
}

export { loadProjectIndependence, useProjectIndependence }
export type { IndependenceState }
