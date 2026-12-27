import { afterEach, describe, expect, it, vi } from 'vitest'
import { addDays, nextOccurrence } from './dates'
import { balanceOf, catchUp, interestFor, resume, statement } from './ledger'
import { CURRENCIES, guessCurrency } from './currency'
import { formatMoney, parseMoney, roundMoney } from './money'
import { convert, getRate, type GetRate } from './rates'
import { emptyData, fillCurrencies } from './schema'
import type { Account, Data, Schedule, Transaction } from './types'

const account = (over: Partial<Account> = {}): Account => ({
  id: 'a', kidId: 'k', name: 'Savings', currency: 'USD', interestRate: 0, interestPeriod: '', interestFrom: '', archived: false, updatedAt: 'u', ...over,
})
const tx = (over: Partial<Transaction> = {}): Transaction => ({
  id: Math.random().toString(), date: '2027-01-01', type: 'credit', accountId: 'a', toAccountId: '', amount: 1000,
  toAmount: over.type === 'transfer' ? over.amount ?? 1000 : 0, originalAmount: 1000, originalCurrency: 'USD', rate: 1, rateDate: '',
  description: '', scheduleId: '', createdBy: '', deleted: false, updatedAt: 'u', ...over,
})
const schedule = (over: Partial<Schedule> = {}): Schedule => ({
  id: 's', type: 'credit', accountId: 'a', toAccountId: '', amount: 500, currency: 'USD', description: 'Allowance', frequency: 'weekly',
  anchorDate: '2027-01-01', nextDate: '2027-01-01', endDate: '', paused: false, deleted: false, updatedAt: 'u', ...over,
})
const data = (over: Partial<Data>): Data => ({ ...emptyData(), Accounts: [account(), account({ id: 'b' })], ...over })

const noRates: GetRate = async (from, to, date) => {
  if (from !== to) throw new Error('No rates')
  return { rate: 1, date }
}
const due = (d: Data, now: string, rates = noRates) => catchUp(d, now, rates)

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
    expect(parseMoney('$1,200.10', 'USD')).toBe(120010)
    expect(parseMoney('.5', 'USD')).toBe(50)
    expect(parseMoney('4.35', 'USD')).toBe(435)
    for (const bad of ['', '.', '0', '-5', '1.234', 'abc', '1,2']) expect(parseMoney(bad, 'USD')).toBeNull()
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
  it('posts every missed week on its own date, including today', async () => {
    const r = await due(data({ Schedules: [schedule()] }), '2027-01-15')
    expect(r.transactions.map((t) => t.date)).toEqual(['2027-01-01', '2027-01-08', '2027-01-15'])
    expect(r.schedules[0].nextDate).toBe('2027-01-22')
  })
  it('does not double post when only the marker failed to save', async () => {
    const d = data({ Schedules: [schedule()] })
    const first = await due(d, '2027-01-15')
    const again = await due({ ...d, Transactions: first.transactions }, '2027-01-15')
    expect(again.transactions).toEqual([])
    expect(again.schedules[0].nextDate).toBe('2027-01-22')
  })
  it('does not bring back an occurrence that was deleted', async () => {
    const d = data({ Schedules: [schedule()] })
    const deleted = (await due(d, '2027-01-01')).transactions.map((t) => ({ ...t, deleted: true }))
    expect((await due({ ...d, Transactions: deleted }, '2027-01-01')).transactions).toEqual([])
  })
  it('stops at the end date, and after a one-time entry', async () => {
    const ended = await due(data({ Schedules: [schedule({ endDate: '2027-01-10' })] }), '2027-02-01')
    expect(ended.transactions).toHaveLength(2)
    expect(ended.schedules[0].nextDate).toBe('')
    const once = await due(data({ Schedules: [schedule({ frequency: 'once' })] }), '2027-02-01')
    expect(once.transactions).toHaveLength(1)
    expect(once.schedules[0].nextDate).toBe('')
  })
  it('leaves paused, deleted and future schedules alone', async () => {
    const Schedules = [schedule({ paused: true }), schedule({ deleted: true }), schedule({ nextDate: '2027-02-02' })]
    expect(await due(data({ Schedules }), '2027-02-01')).toEqual({ transactions: [], schedules: [], accounts: [], waiting: '' })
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
  it('compounds over missed months and counts missed allowance first', async () => {
    const d = data({ Accounts: [saver], Transactions: [tx({ amount: 10000 })] })
    const r = await due(d, '2027-03-01')
    expect(r.transactions.map((t) => [t.date, t.amount])).toEqual([['2027-02-01', 200], ['2027-03-01', 204]])
    expect(r.accounts[0].interestFrom).toBe('2027-03-01')
    const funded = await due(data({ Accounts: [saver], Schedules: [schedule({ frequency: 'once', amount: 10000 })] }), '2027-02-01')
    expect(funded.transactions.find((t) => t.type === 'interest')?.amount).toBe(200)
  })
  it('pays weekly every seven days', async () => {
    const weekly = { ...saver, interestPeriod: 'weekly' as const }
    const r = await due(data({ Accounts: [weekly], Transactions: [tx({ amount: 10000 })] }), '2027-01-14')
    expect(r.transactions.map((t) => [t.date, t.amount])).toEqual([['2027-01-08', 200]])
  })
})

describe('currencies', () => {
  const euro = account({ id: 'e', currency: 'EUR' })
  const rates: GetRate = async (from, to, date) => ({ rate: from === to ? 1 : to === 'EUR' ? 0.9 : to === 'JPY' ? 150.4 : 1.1, date })

  it('guesses from where the device is', () => {
    expect(guessCurrency('Asia/Calcutta', 'en-US')).toBe('INR')
    expect(guessCurrency('Europe/Zurich', 'de-CH')).toBe('CHF')
    expect(guessCurrency('Etc/UTC', 'en-GB')).toBe('GBP')
    expect(guessCurrency('Etc/UTC', 'en')).toBe('USD')
    expect(CURRENCIES).toContain('MXN')
  })
  it('keeps yen whole', () => {
    expect(formatMoney(50000, 'JPY')).toBe('¥500')
    expect(roundMoney(12345, 'JPY')).toBe(12300)
    expect(parseMoney('500', 'JPY')).toBe(50000)
    expect(parseMoney('5.50', 'JPY')).toBeNull()
  })
  it('converts each side of a transfer into its own currency', async () => {
    const c = await convert({ originalAmount: 1000, originalCurrency: 'USD' }, 'USD', 'EUR', '2027-01-04', rates)
    expect(c).toMatchObject({ amount: 1000, toAmount: 900, rate: 0.9, rateDate: '2027-01-04' })
    const t = tx({ type: 'transfer', toAccountId: 'e', ...c })
    expect([balanceOf([t], 'a'), balanceOf([t], 'e')]).toEqual([-1000, 900])
  })
  it('uses the rate of each due date for a foreign allowance', async () => {
    const byDay: GetRate = async (_f, _t, date) => ({ rate: date === '2027-01-01' ? 0.9 : 0.8, date })
    const r = await due(data({ Accounts: [euro], Schedules: [schedule({ accountId: 'e' })] }), '2027-01-08', byDay)
    expect(r.transactions.map((t) => [t.amount, t.originalAmount, t.originalCurrency])).toEqual([[450, 500, 'USD'], [400, 500, 'USD']])
  })
  it('holds back only what needs a missing rate, and the interest that depends on it', async () => {
    const saver = account({ id: 'e', currency: 'EUR', interestRate: 2, interestPeriod: 'monthly', interestFrom: '2027-01-01' })
    const d = data({
      Accounts: [account(), saver], Transactions: [tx({ accountId: 'e' })],
      Schedules: [schedule({ frequency: 'once' }), schedule({ id: 's2', accountId: 'e', frequency: 'once' })],
    })
    const offline = await due(d, '2027-02-01')
    expect(offline.transactions.map((t) => t.accountId)).toEqual(['a'])
    expect(offline.accounts).toEqual([])
    expect(offline.waiting).not.toBe('')
    expect((await due(d, '2027-02-01', rates)).transactions).toHaveLength(3)
  })
  it('reads entries from before currencies as dollars', () => {
    const old = { originalCurrency: '', originalAmount: 0, toAmount: 0 }
    const d = fillCurrencies(data({ Accounts: [account({ currency: '' })], Transactions: [tx({ type: 'transfer', toAccountId: 'b', ...old })] }))
    expect(d.Accounts[0].currency).toBe('USD')
    expect(d.Transactions[0]).toMatchObject({ toAmount: 1000, originalAmount: 1000, originalCurrency: 'USD' })
  })
})

describe('rate lookup', () => {
  afterEach(() => vi.unstubAllGlobals())
  const serve = (reply: (url: string) => unknown) => vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const body = reply(url)
    return new Response(JSON.stringify(body ?? {}), { status: body ? 200 : 404 })
  }))
  it('reports the earlier day when a date has no rate', async () => {
    serve((u) => u.includes('frankfurter') && [{ date: '2027-01-01', base: 'USD', quote: 'EUR', rate: 0.9 }])
    expect(await getRate('USD', 'EUR', '2027-01-03')).toEqual({ rate: 0.9, date: '2027-01-01' })
  })
  it('falls back to the second source, stepping back to a published day', async () => {
    serve((u) => u.includes('currency-api@2027.1.4/v1/currencies/usd.min.json') && { date: '2027-01-04', usd: { eur: 0.91 } })
    expect(await getRate('USD', 'EUR', '2027-01-05')).toEqual({ rate: 0.91, date: '2027-01-04' })
  })
  it('does not remember a failure', async () => {
    serve(() => null)
    await expect(getRate('USD', 'GBP', '2027-01-05')).rejects.toThrow("Couldn't get")
    serve((u) => u.includes('frankfurter') && [{ date: '2027-01-05', base: 'USD', quote: 'GBP', rate: 0.8 }])
    expect((await getRate('USD', 'GBP', '2027-01-05')).rate).toBe(0.8)
  })
})
