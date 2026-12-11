import { useId } from 'react'
import type { ReactNode } from 'react'

export function SettingsSection({
  title,
  description,
  action,
  children,
}: {
  title: string
  description?: ReactNode
  action?: ReactNode
  children?: ReactNode
}) {
  const id = useId()
  return (
    <section className="flex flex-col gap-3" aria-labelledby={id}>
      <div className="flex items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h3 id={id} className="text-heading">
            {title}
          </h3>
          {description === undefined ? undefined : (
            <div className="text-ui font-normal text-muted-foreground">{description}</div>
          )}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

export function SettingsCard({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col divide-y divide-border rounded-lg border bg-card">{children}</div>
  )
}

export function SettingsRow({
  title,
  description,
  control,
  htmlFor,
}: {
  title: ReactNode
  description?: ReactNode
  control?: ReactNode
  htmlFor?: string
}) {
  const Title = htmlFor === undefined ? 'span' : 'label'
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <Title className="text-ui" {...(htmlFor === undefined ? {} : { htmlFor })}>
          {title}
        </Title>
        {description === undefined ? undefined : <div className="text-meta">{description}</div>}
      </div>
      {control === undefined ? undefined : <div className="shrink-0">{control}</div>}
    </div>
  )
}
