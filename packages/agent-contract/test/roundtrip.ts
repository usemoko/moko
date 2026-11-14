import { type } from 'arktype'
import type { Type } from 'arktype'
import { expect } from 'vite-plus/test'

/**
 * Shared assertions for contract round-trip tests. A known wire literal must
 * survive schema validation and a JSON serialize/parse cycle with its
 * semantic data intact; malformed variants must surface as arktype errors.
 */

export function expectRoundTrip(arkSchema: Type<unknown>, sample: unknown): void {
  const parsed = arkSchema(sample)
  expect(parsed).not.toBeInstanceOf(type.errors)
  expect(parsed).toEqual(sample)
  const revived = arkSchema(JSON.parse(JSON.stringify(parsed)))
  expect(revived).not.toBeInstanceOf(type.errors)
  expect(revived).toEqual(sample)
}

export function expectRejected(arkSchema: Type<unknown>, sample: unknown): void {
  expect(arkSchema(sample)).toBeInstanceOf(type.errors)
}
