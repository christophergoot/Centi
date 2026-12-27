import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AuthError, ConflictError, type Backend } from './lib/backend'
import { today } from './lib/dates'
import { forgetToken } from './lib/google'
import { catchUp } from './lib/ledger'
import { getRate, type GetRate } from './lib/rates'
import type { Data, Rec, Tab } from './lib/types'

/** Loads everything, posting whatever has come due first. */
export async function sync(backend: Backend, now = today(), rates: GetRate = getRate): Promise<{ data: Data; posted: number; waiting: string }> {
  const data = await backend.load()
  const due = await catchUp(data, now, rates)
  if (!due.transactions.length && !due.schedules.length && !due.accounts.length) return { data, posted: 0, waiting: due.waiting }
  // Entries first, then the "next date" markers. If this stops in between, the
  // next sync finds the same entry IDs already there and just moves the markers.
  await backend.append('Transactions', due.transactions)
  try {
    await backend.update('Schedules', due.schedules)
    await backend.update('Accounts', due.accounts)
  } catch (e) {
    // The other parent's device moved the markers at the same moment.
    if (!(e instanceof ConflictError)) throw e
  }
  return { data: await backend.load(), posted: due.transactions.length, waiting: due.waiting }
}

interface Store {
  data: Data
  user: string
  syncing: boolean
  error: string
  posted: number
  waiting: string
  dismissPosted(): void
  refresh(): Promise<void>
  add<T extends Tab>(tab: T, ...records: Rec<T>[]): Promise<void>
  save<T extends Tab>(tab: T, ...records: Rec<T>[]): Promise<void>
}

const Ctx = createContext<Store | null>(null)
export const useStore = () => useContext(Ctx)!

export const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.')

export function StoreProvider({ backend, user, canSync, onLeave, children }: {
  backend: Backend
  user: string
  /** Background refreshes are skipped when they would need a sign-in popup. */
  canSync: () => boolean
  onLeave: () => void
  children: ReactNode
}) {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  const [syncing, setSyncing] = useState(false)
  const [posted, setPosted] = useState(0)
  const [waiting, setWaiting] = useState('')
  const queue = useRef<Promise<unknown>>(Promise.resolve())

  const refresh = useCallback(() => {
    const run = queue.current.then(async () => {
      setSyncing(true)
      try {
        const result = await sync(backend)
        setData(result.data)
        setPosted((n) => n + result.posted)
        setWaiting(result.waiting)
        setError('')
      } catch (e) {
        if (e instanceof AuthError) forgetToken()
        setError(message(e))
      } finally {
        setSyncing(false)
      }
    })
    queue.current = run
    return run
  }, [backend])

  const started = useRef(false)
  useEffect(() => {
    if (!started.current) {
      started.current = true
      void refresh()
    }
    const onShow = () => {
      if (document.visibilityState === 'visible' && canSync()) void refresh()
    }
    document.addEventListener('visibilitychange', onShow)
    return () => document.removeEventListener('visibilitychange', onShow)
  }, [refresh, canSync])

  const store = useMemo<Store | null>(() => {
    if (!data) return null
    const write = async (work: () => Promise<void>) => {
      try {
        await work()
      } catch (e) {
        if (e instanceof AuthError) forgetToken()
        if (e instanceof ConflictError) void refresh()
        throw e
      }
      await refresh()
    }
    return {
      data, user, syncing, error, posted, waiting, refresh,
      dismissPosted: () => setPosted(0),
      add: (tab, ...records) => write(() => backend.append(tab, records)),
      save: (tab, ...records) => write(() => backend.update(tab, records)),
    }
  }, [backend, data, user, syncing, error, posted, waiting, refresh])

  if (!store) {
    return (
      <main className="gate">
        {error ? (
          <>
            <h1>Couldn't open your ledger</h1>
            <p className="error" role="alert">{error}</p>
            <div className="row">
              <button className="primary" onClick={() => void refresh()}>Try again</button>
              <button onClick={onLeave}>Use a different spreadsheet</button>
            </div>
          </>
        ) : (
          <p role="status">Opening your ledger…</p>
        )}
      </main>
    )
  }
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>
}
