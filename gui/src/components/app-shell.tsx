import { Sidebar, SidebarInset, SidebarProvider } from '@moko/ui/components/sidebar'
import type { ReactNode } from 'react'

export const contentColumn = 'mx-auto w-full max-w-5xl px-6'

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
      <Sidebar variant="inset">{sidebar}</Sidebar>
      <SidebarInset className="isolate flex h-svh min-h-0 flex-col overflow-hidden md:h-[calc(100svh-1rem)] md:border md:border-border">
        {header}
        <div className="flex min-h-0 flex-1">
          <main className="flex min-h-0 flex-1 flex-col overflow-y-auto has-[[data-slot=message-scroller]]:overflow-hidden">
            <div
              className={`${contentColumn} flex flex-col gap-8 py-8 has-[[data-slot=home-center]]:flex-1 has-[[data-slot=message-scroller]]:min-h-0 has-[[data-slot=message-scroller]]:max-w-none has-[[data-slot=message-scroller]]:flex-1 has-[[data-slot=message-scroller]]:p-0`}
            >
              {children}
            </div>
          </main>
          {panel}
        </div>
        {footer ? (
          <div className="pe-[var(--conversation-gutter,0px)]">
            <div className={`${contentColumn} pb-4`}>{footer}</div>
          </div>
        ) : undefined}
      </SidebarInset>
    </SidebarProvider>
  )
}
