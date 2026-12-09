import type { DatabaseSync } from 'node:sqlite'

import type { DetectedToolchain, ExecutionSetup } from '@moko/agent-contract/execution-setup'

interface ExecutionSetupStore {
  read: () => ExecutionSetup
  setConsent: (consented: boolean) => ExecutionSetup
  recordToolchains: (toolchains: readonly DetectedToolchain[]) => ExecutionSetup
}

interface SetupRow {
  consented_at: number | null
  toolchains: string
  detected_at: number | null
}

function migrateExecutionSetup(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE execution_setup (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      runner_location TEXT NOT NULL DEFAULT 'local' CHECK (runner_location = 'local'),
      consented_at INTEGER,
      toolchains TEXT NOT NULL DEFAULT '[]',
      detected_at INTEGER
    );
    INSERT INTO execution_setup (id) VALUES (1);
  `)
}

function isSetupComplete(setup: Pick<ExecutionSetup, 'consented' | 'toolchains'>): boolean {
  return setup.consented && setup.toolchains.length > 0
}

function createExecutionSetupStore(db: DatabaseSync): ExecutionSetupStore {
  const read = (): ExecutionSetup => {
    const row = db
      .prepare('SELECT consented_at, toolchains, detected_at FROM execution_setup WHERE id = 1')
      .get() as SetupRow | undefined
    const toolchains = JSON.parse(row?.toolchains ?? '[]') as DetectedToolchain[]
    const consentedAt = row?.consented_at ?? null
    const setup = {
      runnerLocation: 'local' as const,
      consented: consentedAt !== null,
      consentedAt,
      toolchains,
      detectedAt: row?.detected_at ?? null,
    }
    return { ...setup, complete: isSetupComplete(setup) }
  }

  return {
    read,
    setConsent: (consented) => {
      if (consented !== read().consented) {
        db.prepare('UPDATE execution_setup SET consented_at = ? WHERE id = 1').run(
          consented ? Date.now() : null,
        )
      }
      return read()
    },
    recordToolchains: (toolchains) => {
      db.prepare('UPDATE execution_setup SET toolchains = ?, detected_at = ? WHERE id = 1').run(
        JSON.stringify(toolchains),
        Date.now(),
      )
      return read()
    },
  }
}

export { createExecutionSetupStore, isSetupComplete, migrateExecutionSetup }
export type { ExecutionSetupStore }
