import { DatabaseSync } from 'node:sqlite'
import type { PrepareOptions, StatementSync } from 'node:sqlite'

const STATEMENT_CACHE_SIZE = 256

class StatementCachingDatabase extends DatabaseSync {
  readonly #statements = new Map<string, StatementSync>()

  override prepare(sql: string, options?: PrepareOptions): StatementSync {
    if (options !== undefined) return super.prepare(sql, options)
    const cached = this.#statements.get(sql)
    if (cached !== undefined) {
      this.#statements.delete(sql)
      this.#statements.set(sql, cached)
      return cached
    }
    const statement = super.prepare(sql)
    if (this.#statements.size >= STATEMENT_CACHE_SIZE) {
      this.#statements.delete(this.#statements.keys().next().value!)
    }
    this.#statements.set(sql, statement)
    return statement
  }

  override close(): void {
    this.#statements.clear()
    super.close()
  }
}

export { StatementCachingDatabase }
