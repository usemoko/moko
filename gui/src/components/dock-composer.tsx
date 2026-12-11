import type { ReasoningLevel } from '@moko/agent-contract'
import { motion } from 'motion/react'
import { useRef, useState } from 'react'

import { transition } from '../lib/motion'
import { Composer } from './composer'
import type { ComposerProps } from './composer'
import type { ComposerCommand } from './composer/composer-suggestions'
import { ModelChip, selectedModel } from './model-chip'
import type { ModelChipHandle } from './model-chip'
import { AddSourceDialog } from './sources/add-source-dialog'
import { PartialPreviewDialog } from './sources/partial-preview-dialog'
import { useAddSource } from './sources/use-add-source'
import { usePartialPreview } from './sources/use-partial-preview'
import { useSourcesCore } from './sources/use-sources-core'
import { useAgentAuthSnapshot } from './use-agent-auth/snapshot'

interface SourceSelection {
  ids: string[]
  setIds: (ids: string[]) => void
}

interface DockComposerProps extends Omit<
  ComposerProps,
  'sources' | 'footerEnd' | 'textFiles' | 'onSubmit'
> {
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
  const sourcePicker = {
    ...core,
    finish: (source: Parameters<typeof core.finish>[0]): void => {
      core.finish(source)
      if (!selection.ids.includes(source.id)) selection.setIds([...selection.ids, source.id])
    },
  }
  const preview = usePartialPreview(sourcePicker)
  const add = useAddSource(sourcePicker, preview)
  const dialogOpen = add.dialogOpen || Boolean(preview.preview)
  const status = !core.loaded
    ? { message: 'Loading Project sources…' }
    : core.error && !dialogOpen
      ? { message: core.error, retry: (): void => void core.reload() }
      : undefined

  return (
    <>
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
          add: add.handleOpen,
          busy: core.busy,
          status,
        }}
      />
      <AddSourceDialog add={add} busy={core.busy} error={dialogOpen ? core.error : undefined} />
      <PartialPreviewDialog
        previewApi={preview}
        busy={core.busy}
        error={dialogOpen ? core.error : undefined}
      />
    </>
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
      description: 'Clear the draft and its selected sources.',
      run: () => {
        props.onChange('')
        sourceSelection?.setIds([])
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
        <Composer {...composer} textFiles={projectId === undefined} />
      )}
    </motion.div>
  )
}
