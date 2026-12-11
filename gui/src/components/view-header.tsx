import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@moko/ui/components/breadcrumb'
import { SidebarTrigger } from '@moko/ui/components/sidebar'
import { Tabs, TabsList, TabsTrigger } from '@moko/ui/components/tabs'
import { Fragment, useEffect, useRef } from 'react'
import type { ReactNode } from 'react'

export interface ViewHeaderProps {
  crumbs?: { label: string; onClick?: () => void }[]
  title: string
  actions?: ReactNode
  tabs?: { value: string; label: string }[]
  activeTab?: string
  onTabChange?: (value: string) => void
  focusOnEntry?: boolean
}

export function ViewHeader({
  crumbs = [],
  title,
  actions,
  tabs,
  activeTab,
  onTabChange,
  focusOnEntry = false,
}: ViewHeaderProps) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (focusOnEntry) heading.current?.focus()
  }, [focusOnEntry])

  useEffect(() => {
    document.title = `${title} — Moko`
  }, [title])

  return (
    <header className="sticky top-0 z-10 flex h-12 items-center gap-2 border-b border-border bg-background px-3">
      <SidebarTrigger />
      <Breadcrumb>
        <BreadcrumbList className="text-heading font-normal">
          {crumbs.map((crumb, index) => (
            <Fragment key={`${index}-${crumb.label}`}>
              <BreadcrumbItem>
                {crumb.onClick ? (
                  <BreadcrumbLink render={<button type="button" onClick={crumb.onClick} />}>
                    {crumb.label}
                  </BreadcrumbLink>
                ) : (
                  <span>{crumb.label}</span>
                )}
              </BreadcrumbItem>
              <BreadcrumbSeparator />
            </Fragment>
          ))}
          <BreadcrumbItem>
            <BreadcrumbPage className="font-medium text-foreground">{title}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <h1 ref={heading} tabIndex={focusOnEntry ? -1 : undefined} className="sr-only">
        {title}
      </h1>
      <div className="flex-1" />
      {tabs && tabs.length > 0 ? (
        <Tabs value={activeTab} onValueChange={(value) => onTabChange?.(String(value))}>
          <TabsList>
            {tabs.map((tab) => (
              <TabsTrigger key={tab.value} value={tab.value}>
                {tab.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      ) : null}
      {actions}
    </header>
  )
}
