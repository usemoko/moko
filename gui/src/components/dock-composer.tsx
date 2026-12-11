import type { ReasoningLevel } from '@moko/agent-contract'
import { motion } from 'motion/react'
import { useRef, useState } from 'react'

import { transition } from '../lib/motion'
import { Composer } from './composer'
import type { ComposerProps } from './composer'
import type { ComposerCommand } from './composer/composer-suggestions'
import { ModelChip, selectedModel } from './model-chip'
import type { ModelChipHandle } from './model-chip'
import { useSourcesCore } from './sources/use-sources-core'
import { useAgentAuthSnapshot } from './use-agent-auth/snapshot'

interface SourceSelection {
  ids: string[]
  setIds: (ids: string[]) => void
}

interface DockComposerProps extends Omit<ComposerProps, 'sources' | 'footerEnd' | 'onSubmit'> {
  projectId?: string
  sourceSelection?: SourceSelection
  onSubmit: (text: string, reasoning?: ReasoningLevel) => void
}

const sourceKindLabel = { text: 'Pasted text', file: 'Text file', pdf: 'PDF', url: 'Web page' }

function ProjectComposer({
  projectId,
  selection,
  composer,
}: {
  projectId: string
  selection: SourceSelection
  composer: ComposerProps
}) {
  const core = useSourcesCore(projectId)
  const status = !core.loaded
    ? { message: 'Loading Project sources…' }
    : core.error
      ? { message: core.error, retry: (): void => void core.reload() }
      : undefined

  return (
    <Composer
      {...composer}
      sources={{
        items: core.sources.map((source) => ({
          id: source.id,
          name: source.name,
          description: source.originUrl
            ? `${sourceKindLabel[source.kind]} · ${source.originUrl}`
            : sourceKindLabel[source.kind],
        })),
        selected: selection.ids,
        change: selection.setIds,
        busy: core.busy,
        status,
      }}
    />
  )
}

export function DockComposer({
  projectId,
  sourceSelection,
  commands = [],
  onSubmit,
  ...props
}: DockComposerProps) {
  const modelPicker = useRef<ModelChipHandle>(null)
  const auth = useAgentAuthSnapshot()
  const { selection } = auth
  const modelKey =
    selection && JSON.stringify([selection.provider, selection.account, selection.model])
  const [choice, setChoice] = useState<{ modelKey: string; level: ReasoningLevel }>()
  const requested = choice?.modelKey === modelKey ? choice?.level : undefined
  const reasoning =
    requested && selectedModel(auth)?.reasoningLevels?.includes(requested) ? requested : undefined
  const actions: ComposerCommand[] = [
    {
      name: 'model',
      description: 'Choose the model used for the next turn.',
      run: () => modelPicker.current?.open(),
    },
    {
      name: 'clear',
      description: 'Clear the draft, its files and selected sources.',
      run: () => {
        props.onChange('')
        sourceSelection?.setIds([])
        props.files?.change([])
      },
    },
    ...commands,
  ]
  const composer = {
    ...props,
    onSubmit: (text: string) => onSubmit(text, reasoning),
    commands: actions,
    footerEnd: (
      <ModelChip
        ref={modelPicker}
        reasoning={reasoning}
        onReasoningChange={(level) =>
          setChoice(modelKey && level ? { modelKey, level } : undefined)
        }
      />
    ),
  }

  return (
    <motion.div
      layoutId="dock-composer"
      layout="position"
      layoutDependency={0}
      transition={transition.panel}
    >
      {projectId !== undefined && sourceSelection ? (
        <ProjectComposer
          key={projectId}
          projectId={projectId}
          selection={sourceSelection}
          composer={composer}
        />
      ) : (
        <Composer {...composer} />
      )}
    </motion.div>
  )
}
