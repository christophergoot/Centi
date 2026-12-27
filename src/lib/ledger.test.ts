import { describe, expect, it } from 'vitest'
import { addDays, nextOccurrence } from './dates'
import { balanceOf, catchUp, interestFor, resume, statement } from './ledger'
import { parseMoney } from './money'
import { emptyData } from './schema'
import type { Account, Data, Schedule, Transaction } from './types'

const account = (over: Partial<Account> = {}): Account => ({
  id: 'a', kidId: 'k', name: 'Savings', interestRate: 0, interestPeriod: '', interestFrom: '', archived: false, updatedAt: 'u', ...over,
})
const tx = (over: Partial<Transaction> = {}): Transaction => ({
  id: Math.random().toString(), date: '2027-01-01', type: 'credit', accountId: 'a', toAccountId: '', amount: 1000,
  description: '', scheduleId: '', createdBy: '', deleted: false, updatedAt: 'u', ...over,
})
const schedule = (over: Partial<Schedule> = {}): Schedule => ({
  id: 's', type: 'credit', accountId: 'a', toAccountId: '', amount: 500, description: 'Allowance', frequency: 'weekly',
  anchorDate: '2027-01-01', nextDate: '2027-01-01', endDate: '', paused: false, deleted: false, updatedAt: 'u', ...over,
})
const data = (over: Partial<Data>): Data => ({ ...emptyData(), Accounts: [account(), account({ id: 'b' })], ...over })

describe('dates', () => {
  it('keeps the 31st through shorter months', () => {
    expect(nextOccurrence('2027-01-31', 'monthly', '2027-01-31')).toBe('2027-02-28')
    expect(nextOccurrence('2027-01-31', 'monthly', '2027-02-28')).toBe('2027-03-31')
    expect(nextOccurrence('2027-12-15', 'monthly', '2027-12-15')).toBe('2028-01-15')
  })
  it('crosses daylight saving changes', () => expect(addDays('2027-03-13', 2)).toBe('2027-03-15'))
})

describe('money', () => {
  it('parses exactly and rejects nonsense', () => {
    expect(parseMoney('$1,200.10')).toBe(120010)
    expect(parseMoney('.5')).toBe(50)
    expect(parseMoney('4.35')).toBe(435)
    for (const bad of ['', '.', '0', '-5', '1.234', 'abc', '1,2']) expect(parseMoney(bad)).toBeNull()
  })
})

describe('balances', () => {
  it('moves transfers between accounts and ignores deleted entries', () => {
    const txs = [tx(), tx({ type: 'transfer', toAccountId: 'b', amount: 300 }), tx({ type: 'debit', amount: 100 }), tx({ deleted: true })]
    expect(balanceOf(txs, 'a')).toBe(600)
    expect(balanceOf(txs, 'b')).toBe(300)
  })
  it('orders a backdated entry by date', () => {
    const lines = statement([tx({ date: '2027-01-05' }), tx({ date: '2027-01-02', amount: 200 })], 'a')
    expect(lines.map((l) => l.balance)).toEqual([1200, 200])
  })
})

describe('catch-up', () => {
  it('posts every missed week on its own date, including today', () => {
    const r = catchUp(data({ Schedules: [schedule()] }), '2027-01-15')
    expect(r.transactions.map((t) => t.date)).toEqual(['2027-01-01', '2027-01-08', '2027-01-15'])
    expect(r.schedules[0].nextDate).toBe('2027-01-22')
  })
  it('does not double post when only the marker failed to save', () => {
    const d = data({ Schedules: [schedule()] })
    const first = catchUp(d, '2027-01-15')
    const again = catchUp({ ...d, Transactions: first.transactions }, '2027-01-15')
    expect(again.transactions).toEqual([])
    expect(again.schedules[0].nextDate).toBe('2027-01-22')
  })
  it('does not bring back an occurrence that was deleted', () => {
    const d = data({ Schedules: [schedule()] })
    const deleted = catchUp(d, '2027-01-01').transactions.map((t) => ({ ...t, deleted: true }))
    expect(catchUp({ ...d, Transactions: deleted }, '2027-01-01').transactions).toEqual([])
  })
  it('stops at the end date, and after a one-time entry', () => {
    const ended = catchUp(data({ Schedules: [schedule({ endDate: '2027-01-10' })] }), '2027-02-01')
    expect(ended.transactions).toHaveLength(2)
    expect(ended.schedules[0].nextDate).toBe('')
    const once = catchUp(data({ Schedules: [schedule({ frequency: 'once' })] }), '2027-02-01')
    expect(once.transactions).toHaveLength(1)
    expect(once.schedules[0].nextDate).toBe('')
  })
  it('leaves paused, deleted and future schedules alone', () => {
    const Schedules = [schedule({ paused: true }), schedule({ deleted: true }), schedule({ nextDate: '2027-02-02' })]
    expect(catchUp(data({ Schedules }), '2027-02-01')).toEqual({ transactions: [], schedules: [], accounts: [] })
  })
  it('skips what was missed during a pause', () => {
    expect(resume(schedule({ paused: true }), '2027-01-20')).toMatchObject({ paused: false, nextDate: '2027-01-22' })
  })
})

describe('interest', () => {
  const saver = account({ interestRate: 2, interestPeriod: 'monthly', interestFrom: '2027-01-01' })
  it('pays the rate on a steady balance', () => expect(interestFor(saver, [tx({ amount: 10000 })])).toBe(200))
  it('uses the average balance, so a last-day deposit earns little', () => {
    expect(interestFor(saver, [tx({ amount: 31000, date: '2027-01-31' })])).toBe(20)
  })
  it('pro-rates a mid-month start', () => {
    expect(interestFor({ ...saver, interestFrom: '2027-01-17' }, [tx({ amount: 31000 })])).toBe(300)
  })
  it('never charges for a negative balance', () => expect(interestFor(saver, [tx({ type: 'debit' })])).toBe(0))
  it('compounds over missed months and counts missed allowance first', () => {
    const d = data({ Accounts: [saver], Transactions: [tx({ amount: 10000 })] })
    const r = catchUp(d, '2027-03-01')
    expect(r.transactions.map((t) => [t.date, t.amount])).toEqual([['2027-02-01', 200], ['2027-03-01', 204]])
    expect(r.accounts[0].interestFrom).toBe('2027-03-01')
    const funded = catchUp(data({ Accounts: [saver], Schedules: [schedule({ frequency: 'once', amount: 10000 })] }), '2027-02-01')
    expect(funded.transactions.find((t) => t.type === 'interest')?.amount).toBe(200)
  })
  it('pays weekly every seven days', () => {
    const weekly = { ...saver, interestPeriod: 'weekly' as const }
    const r = catchUp(data({ Accounts: [weekly], Transactions: [tx({ amount: 10000 })] }), '2027-01-14')
    expect(r.transactions.map((t) => [t.date, t.amount])).toEqual([['2027-01-08', 200]])
  })
})
