import type { Data, Rec, Tab } from './types'

export interface Backend {
  load(): Promise<Data>
  /** Adding a record whose ID already exists is harmless: the first one wins. */
  append<T extends Tab>(tab: T, records: Rec<T>[]): Promise<void>
  /**
   * Replaces records by ID. Each record's `updatedAt` must still match what is
   * stored; otherwise someone else changed it and nothing is written.
   */
  update<T extends Tab>(tab: T, records: Rec<T>[]): Promise<void>
}

export class ConflictError extends Error {
  constructor() {
    super('Someone else changed this since you opened it. Close this, check the latest version, and try again.')
  }
}
export class AuthError extends Error {}

let last = 0
/** Always increasing, so two quick saves never share a timestamp. */
export function stamp(): string {
  last = Math.max(Date.now(), last + 1)
  return new Date(last).toISOString()
}

export const newId = () => crypto.randomUUID()
