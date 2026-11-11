import type { Session } from '@moko/auth'
import type { Database } from '@moko/db'

export interface Context {
  session: Session | null
  db: Database
}
