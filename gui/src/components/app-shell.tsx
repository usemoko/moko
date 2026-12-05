import { Sidebar, SidebarInset, SidebarProvider } from '@moko/ui/components/sidebar'
import type { ReactNode } from 'react'

const contentColumn = 'mx-auto w-full max-w-5xl px-6'

export interface AppShellProps {
  sidebar: ReactNode
  header: ReactNode
  panel?: ReactNode
  footer?: ReactNode
  children: ReactNode
}

export function AppShell({ sidebar, header, panel, footer, children }: AppShellProps) {
  return (
    <SidebarProvider className="h-svh w-full">
      <Sidebar>{sidebar}</Sidebar>
      <SidebarInset className="flex h-svh min-h-0 flex-col">
        {header}
        <div className="flex min-h-0 flex-1">
          <main className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            <div className={`${contentColumn} flex flex-col gap-8 py-8`}>{children}</div>
          </main>
          {panel}
        </div>
        {footer ? <div className={`${contentColumn} pb-4`}>{footer}</div> : undefined}
      </SidebarInset>
    </SidebarProvider>
  )
}
