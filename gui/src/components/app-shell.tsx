import { Sidebar, SidebarInset, SidebarProvider } from '@moko/ui/components/sidebar'
import type { ReactNode } from 'react'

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
            <div className="mx-auto flex w-full max-w-measure flex-col gap-8 px-6 py-8">
              {children}
            </div>
          </main>
          {panel}
        </div>
        {footer ? <div className="mx-auto w-full max-w-measure px-6 pb-4">{footer}</div> : null}
      </SidebarInset>
    </SidebarProvider>
  )
}
