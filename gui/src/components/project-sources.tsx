import { Button } from '@moko/ui/components/button'
import { Plus } from 'lucide-react'

import type { Project } from '../lib/chat'
import { ContextPanel } from './context-panel'
import { InlineError } from './inline-error'
import { ScreenHeader } from './screen-header'
import { SettingsSection } from './settings/settings-section'
import { ShellSlot } from './shell-slots'
import { AddSourceDialog } from './sources/add-source-dialog'
import { DeleteSourceDialog } from './sources/delete-source-dialog'
import { Dropzone } from './sources/dropzone'
import { EligibilityNotice } from './sources/eligibility-notice'
import { PartialPreviewDialog } from './sources/partial-preview-dialog'
import { ProjectFolder } from './sources/project-folder'
import { ReplaceDialog } from './sources/replace-dialog'
import { SourceDetail } from './sources/source-detail'
import { SourceList } from './sources/source-list'
import { useAddSource } from './sources/use-add-source'
import { usePartialPreview } from './sources/use-partial-preview'
import { useRemoveAndOpen, useRename, useReplace } from './sources/use-row-actions'
import { useSourcesCore } from './sources/use-sources-core'

interface ProjectSourcesProps {
  project: Project
  onProject: () => void
  onSwitchAccount: () => void
}

function useSourcesScreen(projectId: string) {
  const core = useSourcesCore(projectId)
  const previewApi = usePartialPreview(core)
  const add = useAddSource(core, previewApi)
  const rename = useRename(core)
  const replace = useReplace(core, previewApi)
  const row = useRemoveAndOpen(core)
  return { core, previewApi, add, rename, replace, row }
}

function ProjectSources({ project, onProject, onSwitchAccount }: ProjectSourcesProps) {
  const { core, previewApi, add, rename, replace, row } = useSourcesScreen(project.id)
  const dialogOpen = add.dialogOpen || replace.target !== undefined || !!previewApi.preview
  const pageError = dialogOpen || !core.loaded ? undefined : core.error
  const dialogError = dialogOpen ? core.error : undefined

  const handleCloseDetail = (): void => core.setOpen(undefined)
  const hasSources = core.sources.length > 0

  return (
    <div className="flex flex-col gap-8" data-testid="project-sources">
      <ScreenHeader
        crumbs={[{ label: project.title, onClick: onProject }]}
        title="Sources"
        actions={
          hasSources ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={core.busy}
              onClick={add.handleOpen}
            >
              <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
              Add source
            </Button>
          ) : undefined
        }
      />
      <EligibilityNotice onSwitchAccount={onSwitchAccount} />
      {pageError ? (
        <InlineError message={pageError} onRetry={() => void core.reload()} />
      ) : undefined}
      <SettingsSection
        title="Material"
        description="Notes, papers and web pages Moko teaches from in this Project."
      >
        <SourceList
          sources={core.sources}
          loaded={core.loaded}
          busy={core.busy}
          rename={rename}
          onOpen={(id) => void row.handleOpenSource(id)}
          onReplace={(source) => void replace.handleStart(source)}
          onDelete={row.setPending}
        />
        {core.loaded ? (
          <Dropzone
            empty={!hasSources}
            busy={core.busy}
            onFile={(file) => void add.handleDropFile(file)}
            onAdd={add.handleOpen}
          />
        ) : undefined}
      </SettingsSection>
      <ProjectFolder projectId={project.id} />
      <AddSourceDialog add={add} busy={core.busy} error={dialogError} />
      <ReplaceDialog replace={replace} busy={core.busy} error={dialogError} />
      <PartialPreviewDialog previewApi={previewApi} busy={core.busy} error={dialogError} />
      <DeleteSourceDialog
        source={row.pending}
        busy={core.busy}
        onCancel={() => row.setPending(undefined)}
        onConfirm={() => void row.handleConfirmRemove()}
      />
      <ShellSlot name="panel">
        <ContextPanel
          open={core.open !== undefined}
          title={core.open?.name ?? 'Source'}
          onClose={handleCloseDetail}
        >
          {core.open ? (
            <SourceDetail
              source={core.open}
              busy={core.busy}
              onRefresh={() => void row.handleRefresh()}
            />
          ) : undefined}
        </ContextPanel>
      </ShellSlot>
    </div>
  )
}

export { ProjectSources }
export type { ProjectSourcesProps }
