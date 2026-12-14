import { Tabs, TabsContent, TabsList, TabsTrigger } from '@moko/ui/components/tabs'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { motion } from 'motion/react'
import type { ReactNode } from 'react'

import { AccountList } from '../components/account-list'
import { ScreenHeader } from '../components/screen-header'
import { AppearanceTab } from '../components/settings/appearance-tab'
import { CodeExecutionTab } from '../components/settings/code-execution-tab'
import { ShortcutsTab } from '../components/settings/shortcuts-tab'
import { TeachingTab } from '../components/settings/teaching-tab'
import { VoiceTab } from '../components/settings/voice-tab'
import { parseSettingsTab } from './settings-tab'

function TabPanel({ children }: { children: ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}>
      {children}
    </motion.div>
  )
}

function SettingsScreen() {
  const { tab } = useSearch({ from: '/app/settings' })
  const navigate = useNavigate()
  const handleTabChange = (value: unknown) => {
    void navigate({ to: '/settings', search: { tab: parseSettingsTab(value) }, replace: true })
  }
  return (
    <>
      <ScreenHeader title="Settings" />
      <Tabs value={tab} onValueChange={handleTabChange} className="max-w-3xl gap-8">
        <TabsList variant="line">
          <TabsTrigger value="accounts">Accounts</TabsTrigger>
          <TabsTrigger value="teaching">Teaching</TabsTrigger>
          <TabsTrigger value="execution">Code execution</TabsTrigger>
          <TabsTrigger value="voice">Voice</TabsTrigger>
          <TabsTrigger value="appearance">Appearance</TabsTrigger>
          <TabsTrigger value="shortcuts">Shortcuts</TabsTrigger>
        </TabsList>
        <TabsContent value="accounts">
          <TabPanel>
            <AccountList />
          </TabPanel>
        </TabsContent>
        <TabsContent value="teaching">
          <TabPanel>
            <TeachingTab />
          </TabPanel>
        </TabsContent>
        <TabsContent value="execution">
          <TabPanel>
            <CodeExecutionTab />
          </TabPanel>
        </TabsContent>
        <TabsContent value="voice">
          <TabPanel>
            <VoiceTab />
          </TabPanel>
        </TabsContent>
        <TabsContent value="appearance">
          <TabPanel>
            <AppearanceTab />
          </TabPanel>
        </TabsContent>
        <TabsContent value="shortcuts">
          <TabPanel>
            <ShortcutsTab />
          </TabPanel>
        </TabsContent>
      </Tabs>
    </>
  )
}

export { SettingsScreen }
