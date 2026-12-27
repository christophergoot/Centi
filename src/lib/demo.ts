import { ConflictError, stamp, type Backend } from './backend'
import { addDays, today } from './dates'
import type { Data, Rec, Tab } from './types'

const KEY = 'centi.demo.2'

/** Sample data kept in this browser only, for trying the app without Google. */
export class DemoBackend implements Backend {
  private read(): Data {
    const saved = localStorage.getItem(KEY)
    if (saved) return JSON.parse(saved) as Data
    const data = seed()
    this.write(data)
    return data
  }
  private write(data: Data) {
    localStorage.setItem(KEY, JSON.stringify(data))
  }
  async load() {
    return this.read()
  }
  async append<T extends Tab>(tab: T, records: Rec<T>[]) {
    const data = this.read()
    const list = data[tab] as Rec<T>[]
    for (const r of records) if (!list.some((x) => x.id === r.id)) list.push({ ...r, updatedAt: stamp() })
    this.write(data)
  }
  async update<T extends Tab>(tab: T, records: Rec<T>[]) {
    const data = this.read()
    const list = data[tab] as Rec<T>[]
    for (const r of records) {
      const i = list.findIndex((x) => x.id === r.id)
      if (i < 0 || list[i].updatedAt !== r.updatedAt) throw new ConflictError()
      list[i] = { ...r, updatedAt: stamp() }
    }
    this.write(data)
  }
}

export const resetDemo = () => localStorage.removeItem(KEY)

function seed(): Data {
  const now = today()
  const u = { updatedAt: stamp() }
  const start = addDays(now, -65)
  const account = (id: string, kidId: string, name: string, rate = 0, currency = 'USD') => ({
    id, kidId, name, currency, interestRate: rate, interestPeriod: rate ? ('monthly' as const) : ('' as const),
    interestFrom: rate ? start : '', archived: false, ...u,
  })
  const tx = (id: string, ago: number, type: 'credit' | 'debit' | 'transfer', accountId: string, amount: number, description: string, toAccountId = '') => ({
    id, date: addDays(now, -ago), type, accountId, toAccountId, amount, description,
    toAmount: type === 'transfer' ? amount : 0, originalAmount: amount, originalCurrency: accountId === 'a5' ? 'EUR' : 'USD',
    rate: 1, rateDate: '', scheduleId: '', createdBy: 'Demo parent', deleted: false, ...u,
  })
  const allowance = (id: string, accountId: string, amount: number, first: number) => ({
    id, type: 'credit' as const, accountId, toAccountId: '', amount, currency: 'USD', description: 'Allowance',
    frequency: 'weekly' as const, anchorDate: addDays(now, -first), nextDate: addDays(now, -first),
    endDate: '', paused: false, deleted: false, ...u,
  })
  return {
    Kids: [
      { id: 'k1', name: 'Maya', color: 'plum', archived: false, ...u },
      { id: 'k2', name: 'Theo', color: 'teal', archived: false, ...u },
    ],
    Accounts: [
      account('a1', 'k1', 'Spending'), account('a2', 'k1', 'Savings', 2),
      account('a3', 'k2', 'Spending'), account('a4', 'k2', 'Savings', 3),
      account('a5', 'k2', 'Trip money', 0, 'EUR'),
    ],
    Transactions: [
      tx('t1', 64, 'credit', 'a2', 12000, 'Opening balance'),
      tx('t2', 64, 'credit', 'a4', 4500, 'Opening balance'),
      tx('t8', 20, 'credit', 'a5', 4000, 'From Aunt Lena'),
      tx('t3', 30, 'credit', 'a1', 2500, 'Birthday money from Grandma'),
      tx('t4', 24, 'transfer', 'a1', 1500, 'Saving for a bike', 'a2'),
      tx('t5', 12, 'debit', 'a1', 1299, 'Paint set'),
      tx('t6', 9, 'debit', 'a3', 475, 'Trading cards'),
      tx('t7', 3, 'transfer', 'a1', 200, 'Paid back Theo', 'a3'),
    ],
    Schedules: [allowance('s1', 'a1', 800, 58), allowance('s2', 'a3', 500, 58)],
  }
}
