import { sql } from 'drizzle-orm'
import { integer } from 'drizzle-orm/sqlite-core'

const onUpdateNow = () =>
  /* @__PURE__ */
  new Date()

/**
 * Millisecond timestamp defaulting to the current time, shared by every
 * `created_at` / `updated_at` column (same default SQL as the generated
 * migrations expect).
 *
 * @param {string} name - the column name.
 * @returns {*} the column builder; chain `.$onUpdate(onUpdateNow)` for
 * `updated_at` columns.
 */
const timestampNow = (name: string) =>
  /* @__PURE__ */
  integer(name, { mode: 'timestamp_ms' })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull()

export { onUpdateNow, timestampNow }
