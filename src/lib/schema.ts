import { fromSheetSerial, isDate } from './dates'
import type { Data, Rec, Tab } from './types'

type Kind = 'text' | 'money' | 'number' | 'date' | 'flag'
export type Cell = string | number | boolean | null

/** The columns Centi writes to each tab of the spreadsheet. */
export const SCHEMA: { [T in Tab]: Record<keyof Rec<T> & string, Kind> } = {
  Kids: { id: 'text', name: 'text', color: 'text', archived: 'flag', updatedAt: 'text' },
  Accounts: {
    id: 'text', kidId: 'text', name: 'text', interestRate: 'number', interestPeriod: 'text',
    interestFrom: 'date', archived: 'flag', updatedAt: 'text', currency: 'text',
  },
  Transactions: {
    id: 'text', date: 'date', type: 'text', accountId: 'text', toAccountId: 'text', amount: 'money',
    description: 'text', scheduleId: 'text', createdBy: 'text', deleted: 'flag', updatedAt: 'text',
    toAmount: 'money', originalAmount: 'money', originalCurrency: 'text', rate: 'number', rateDate: 'date',
  },
  Schedules: {
    id: 'text', type: 'text', accountId: 'text', toAccountId: 'text', amount: 'money', description: 'text',
    frequency: 'text', anchorDate: 'date', nextDate: 'date', endDate: 'date', paused: 'flag',
    deleted: 'flag', updatedAt: 'text', currency: 'text',
  },
}

/** Added after the first release. Older spreadsheets get these columns on the next save. */
const ADDED: Partial<Record<Tab, string[]>> = {
  Accounts: ['currency'],
  Transactions: ['toAmount', 'originalAmount', 'originalCurrency', 'rate', 'rateDate'],
  Schedules: ['currency'],
}

/** Column headings an older spreadsheet still needs. */
export const missingColumns = (tab: Tab, header: Cell[]) => (ADDED[tab] ?? []).filter((f) => !header.includes(f))

export const TABS = Object.keys(SCHEMA) as Tab[]

const ALLOWED: Record<string, string[]> = {
  'Accounts.interestPeriod': ['', 'weekly', 'monthly'],
  'Transactions.type': ['credit', 'debit', 'transfer', 'interest'],
  'Schedules.type': ['credit', 'debit', 'transfer'],
  'Schedules.frequency': ['once', 'weekly', 'biweekly', 'monthly'],
}
const REQUIRED = new Set(['Transactions.date'])

function decode(kind: Kind, raw: Cell | undefined, optional = false): unknown {
  const text = String(raw ?? '').trim()
  switch (kind) {
    case 'text':
      return String(raw ?? '')
    case 'flag':
      return raw === true || text.toUpperCase() === 'TRUE'
    case 'date': {
      const d = typeof raw === 'number' ? fromSheetSerial(raw) : text
      if (d && !isDate(d)) throw new Error('is not a date like 2027-01-31')
      return d
    }
    case 'number':
    case 'money': {
      const n = typeof raw === 'number' ? raw : text === '' && (optional || kind === 'number') ? 0 : text === '' ? NaN : Number(text)
      if (!Number.isFinite(n) || n < 0) throw new Error('is not a valid number')
      return kind === 'money' ? Math.round(n * 100) : n
    }
  }
}

/** Finds each column by its heading, so a parent can add or reorder columns by hand. */
export function columnsOf(tab: Tab, header: Cell[]): Map<string, number> {
  const columns = new Map<string, number>()
  for (const field of Object.keys(SCHEMA[tab])) {
    const i = header.indexOf(field)
    if (i < 0 && ADDED[tab]?.includes(field)) continue
    if (i < 0) throw new Error(`The ${tab} tab of your spreadsheet is missing its "${field}" column.`)
    columns.set(field, i)
  }
  return columns
}

export function decodeRows<T extends Tab>(tab: T, values: Cell[][]): Rec<T>[] {
  const columns = columnsOf(tab, values[0] ?? [])
  const seen = new Set<string>()
  const out: Rec<T>[] = []
  values.slice(1).forEach((row, i) => {
    const id = String(row[columns.get('id')!] ?? '')
    // The first row with an ID wins; repeats come from two devices posting the same entry.
    if (!id || seen.has(id)) return
    seen.add(id)
    const rec: Record<string, unknown> = {}
    for (const [field, kind] of Object.entries(SCHEMA[tab]) as [string, Kind][]) {
      const key = `${tab}.${field}`
      try {
        const value = decode(kind, row[columns.get(field) ?? -1], ADDED[tab]?.includes(field))
        if (ALLOWED[key] && !ALLOWED[key].includes(value as string)) throw new Error('has an unknown value')
        if (REQUIRED.has(key) && !value) throw new Error('is empty')
        rec[field] = value
      } catch (e) {
        throw new Error(`${tab} tab, row ${i + 2}: "${field}" ${(e as Error).message}. Fix it in the spreadsheet, then refresh.`)
      }
    }
    out.push(rec as unknown as Rec<T>)
  })
  return out
}

/** Entries from before currencies existed were all in US dollars and never converted. */
export function fillCurrencies(data: Data): Data {
  const Accounts = data.Accounts.map((a) => (a.currency ? a : { ...a, currency: 'USD' }))
  const currency = new Map(Accounts.map((a) => [a.id, a.currency]))
  return {
    ...data,
    Accounts,
    Transactions: data.Transactions.map((t) => (t.originalCurrency ? t : {
      ...t,
      originalCurrency: currency.get(t.accountId) ?? 'USD',
      originalAmount: t.amount,
      toAmount: t.type === 'transfer' ? t.amount : 0,
      rate: 1,
    })),
    Schedules: data.Schedules.map((s) => (s.currency ? s : { ...s, currency: currency.get(s.accountId) ?? 'USD' })),
  }
}

/** Columns Centi doesn't know about are null, which the Sheets API leaves untouched. */
export function encodeRow<T extends Tab>(tab: T, rec: Rec<T>, header: Cell[]): Cell[] {
  const columns = columnsOf(tab, header)
  const row: Cell[] = header.map(() => null)
  for (const [field, kind] of Object.entries(SCHEMA[tab]) as [string, Kind][]) {
    const value = (rec as unknown as Record<string, Cell>)[field]
    row[columns.get(field)!] = kind === 'money' ? (value as number) / 100 : value
  }
  return row
}

export const emptyData = (): Data => ({ Kids: [], Accounts: [], Transactions: [], Schedules: [] })
