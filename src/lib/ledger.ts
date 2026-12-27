import { addDays, daysBetween, firstOfNextMonth, nextOccurrence } from './dates'
import type { Account, Data, Schedule, Transaction } from './types'

/** How much a transaction changes one account, in cents. */
export function effectOn(tx: Transaction, accountId: string): number {
  if (tx.deleted) return 0
  let change = 0
  if (tx.accountId === accountId) {
    change += tx.type === 'credit' || tx.type === 'interest' ? tx.amount : -tx.amount
  }
  if (tx.type === 'transfer' && tx.toAccountId === accountId) change += tx.amount
  return change
}

export const balanceOf = (txs: Transaction[], accountId: string) =>
  txs.reduce((sum, tx) => sum + effectOn(tx, accountId), 0)

/** One account's history, newest first, with the balance after each entry. */
export function statement(txs: Transaction[], accountId: string) {
  let balance = 0
  return txs
    .filter((t) => !t.deleted && (t.accountId === accountId || t.toAccountId === accountId))
    .map((tx, i) => ({ tx, i }))
    .sort((a, b) => a.tx.date.localeCompare(b.tx.date) || a.i - b.i)
    .map(({ tx }) => {
      const change = effectOn(tx, accountId)
      balance += change
      return { tx, change, balance }
    })
    .reverse()
}

export const interestPeriodEnd = (a: Account) =>
  a.interestPeriod === 'weekly' ? addDays(a.interestFrom, 7) : firstOfNextMonth(a.interestFrom)

/**
 * Interest for the period starting at `interestFrom`: the rate times the average
 * daily balance. A period that started partway through the month is pro-rated,
 * and overdrawn days count as zero.
 */
export function interestFor(account: Account, txs: Transaction[]): number {
  const from = account.interestFrom
  const end = interestPeriodEnd(account)
  const length = account.interestPeriod === 'weekly' ? 7 : daysBetween(`${from.slice(0, 7)}-01`, end)

  let balance = 0
  const changes = new Map<string, number>()
  for (const tx of txs) {
    if (tx.date >= end) continue
    const change = effectOn(tx, account.id)
    if (tx.date < from) balance += change
    else changes.set(tx.date, (changes.get(tx.date) ?? 0) + change)
  }
  let total = 0
  for (let day = from; day < end; day = addDays(day, 1)) {
    balance += changes.get(day) ?? 0
    total += Math.max(0, balance)
  }
  return Math.round((total * account.interestRate) / 100 / length)
}

export interface CatchUp {
  transactions: Transaction[]
  schedules: Schedule[]
  accounts: Account[]
}

/**
 * Works out everything that came due up to and including `now`.
 *
 * IDs are built from the schedule or account plus the due date. If two parents
 * open the app at once, or a save is cut off halfway, the same entry gets the
 * same ID and is only counted once.
 */
export function catchUp(data: Data, now: string): CatchUp {
  const seen = new Set(data.Transactions.map((t) => t.id))
  const open = new Set(data.Accounts.filter((a) => !a.archived).map((a) => a.id))
  const out: CatchUp = { transactions: [], schedules: [], accounts: [] }

  const post = (t: Pick<Transaction, 'id' | 'date' | 'type' | 'accountId' | 'amount' | 'description'> & Partial<Transaction>) => {
    if (seen.has(t.id)) return
    seen.add(t.id)
    out.transactions.push({ toAccountId: '', scheduleId: '', createdBy: 'Centi', deleted: false, updatedAt: '', ...t })
  }

  for (const s of data.Schedules) {
    if (s.deleted || s.paused || !s.nextDate || s.nextDate > now) continue
    if (!open.has(s.accountId) || (s.type === 'transfer' && !open.has(s.toAccountId))) continue
    let next = s.nextDate
    while (next && next <= now && (!s.endDate || next <= s.endDate)) {
      post({
        id: `sch:${s.id}:${next}`,
        date: next,
        type: s.type,
        accountId: s.accountId,
        toAccountId: s.toAccountId,
        amount: s.amount,
        description: s.description,
        scheduleId: s.id,
      })
      next = nextOccurrence(s.anchorDate, s.frequency, next)
    }
    if (next && s.endDate && next > s.endDate) next = ''
    out.schedules.push({ ...s, nextDate: next })
  }

  // After schedules, so a missed allowance earns the interest it should have.
  for (const original of data.Accounts) {
    if (!open.has(original.id) || !original.interestPeriod || !original.interestFrom) continue
    let account = original
    for (let end = interestPeriodEnd(account); end <= now; end = interestPeriodEnd(account)) {
      const amount = interestFor(account, [...data.Transactions, ...out.transactions])
      if (amount > 0) {
        post({ id: `int:${account.id}:${end}`, date: end, type: 'interest', accountId: account.id, amount, description: 'Interest' })
      }
      account = { ...account, interestFrom: end }
    }
    if (account !== original) out.accounts.push(account)
  }
  return out
}

/** When a paused schedule resumes, occurrences missed while paused are skipped. */
export function resume(s: Schedule, now: string): Schedule {
  let next = s.nextDate
  while (next && next < now) next = nextOccurrence(s.anchorDate, s.frequency, next)
  if (next && s.endDate && next > s.endDate) next = ''
  return { ...s, paused: false, nextDate: next }
}
