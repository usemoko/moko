import { Tabs, TabsContent, TabsList, TabsTrigger } from '@moko/ui/components/tabs'
import { createRoute, useNavigate } from '@tanstack/react-router'

import { AccountList } from '../components/account-list'
import { ScreenHeader } from '../components/screen-header'
import { AppearanceTab } from '../components/settings/appearance-tab'
import { CodeExecutionTab } from '../components/settings/code-execution-tab'
import { ShortcutsTab } from '../components/settings/shortcuts-tab'
import { TeachingTab } from '../components/settings/teaching-tab'
import { Route as appRoute } from './app-layout'

const TABS = ['accounts', 'teaching', 'execution', 'appearance', 'shortcuts'] as const
type SettingsTab = (typeof TABS)[number]

function parseTab(value: unknown): SettingsTab {
  return TABS.find((tab) => tab === value) ?? 'accounts'
}

function SettingsScreen() {
  const { tab } = Route.useSearch()
  const navigate = useNavigate()
  const handleTabChange = (value: unknown) => {
    void navigate({ to: '/settings', search: { tab: parseTab(value) }, replace: true })
  }
  return (
    <>
      <ScreenHeader title="Settings" />
      <Tabs value={tab} onValueChange={handleTabChange} className="max-w-3xl gap-8">
        <TabsList variant="line">
          <TabsTrigger value="accounts">Accounts</TabsTrigger>
          <TabsTrigger value="teaching">Teaching</TabsTrigger>
          <TabsTrigger value="execution">Code execution</TabsTrigger>
          <TabsTrigger value="appearance">Appearance</TabsTrigger>
          <TabsTrigger value="shortcuts">Shortcuts</TabsTrigger>
        </TabsList>
        <TabsContent value="accounts">
          <AccountList />
        </TabsContent>
        <TabsContent value="teaching">
          <TeachingTab />
        </TabsContent>
        <TabsContent value="execution">
          <CodeExecutionTab />
        </TabsContent>
        <TabsContent value="appearance">
          <AppearanceTab />
        </TabsContent>
        <TabsContent value="shortcuts">
          <ShortcutsTab />
        </TabsContent>
      </Tabs>
    </>
  )
}

export const Route = createRoute({
  getParentRoute: () => appRoute,
  path: '/settings',
  validateSearch: (search: { tab?: unknown }): { tab?: SettingsTab } => ({
    tab: parseTab(search.tab),
  }),
  component: SettingsScreen,
})

export { SettingsScreen }
