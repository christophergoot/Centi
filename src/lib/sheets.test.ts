import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sync } from '../store'
import { AuthError, ConflictError } from './backend'
import { SCHEMA, TABS, type Cell } from './schema'
import { SheetsBackend } from './sheets'
import type { Kid, Tab } from './types'

/** A small stand-in for the Sheets API that follows its documented request shapes. */
let sheet: Record<Tab, Cell[][]>
let failNext = ''

async function fakeFetch(input: string, init?: RequestInit) {
  const url = new URL(input)
  const op = url.pathname.split('/').slice(4).join('/')
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
  if (failNext && url.pathname.includes(failNext)) {
    failNext = ''
    return reply({ error: { message: 'boom' } }, 500)
  }
  const body = init?.body ? JSON.parse(String(init.body)) : null
  const put = (tab: Tab, row: number, values: Cell[]) => {
    const target = (sheet[tab][row] ??= [])
    values.forEach((v, i) => { if (v !== null) target[i] = v })
  }
  if (op === 'values:batchGet') {
    return reply({ valueRanges: url.searchParams.getAll('ranges').map((r) => {
      const [tab, part] = r.split('!') as [Tab, string?]
      return { values: part ? sheet[tab].slice(0, 1) : sheet[tab] }
    }) })
  }
  if (op === 'values:batchUpdate') {
    for (const d of body.data) {
      const [tab, cell] = d.range.split('!')
      put(tab, Number(cell.slice(1)) - 1, d.values[0])
    }
    return reply({})
  }
  const append = op.match(/^values\/(\w+)!A1:append$/)
  if (append) {
    for (const v of body.values) put(append[1] as Tab, sheet[append[1] as Tab].length, v)
    return reply({})
  }
  return reply({ error: { message: `unexpected ${op}` } }, 404)
}

const backend = new SheetsBackend('ID', async () => 'token')
const kid: Kid = { id: 'k', name: '=1+1', color: 'teal', archived: false, updatedAt: '' }

beforeEach(() => {
  sheet = Object.fromEntries(TABS.map((t) => [t, [Object.keys(SCHEMA[t])]])) as Record<Tab, Cell[][]>
  failNext = ''
  vi.stubGlobal('fetch', vi.fn(fakeFetch))
})
afterEach(() => vi.unstubAllGlobals())

const seedAllowance = async () => {
  await backend.append('Accounts', [{ id: 'a', kidId: 'k', name: 'Save', currency: 'USD', interestRate: 2, interestPeriod: 'monthly', interestFrom: '2027-01-01', archived: false, updatedAt: '' }])
  await backend.append('Schedules', [{ id: 's', type: 'credit', accountId: 'a', toAccountId: '', amount: 1050, currency: 'USD', description: 'Allowance', frequency: 'weekly', anchorDate: '2027-01-01', nextDate: '2027-01-01', endDate: '', paused: false, deleted: false, updatedAt: '' }])
}

describe('SheetsBackend', () => {
  it('round-trips records and stores readable dollar amounts', async () => {
    await seedAllowance()
    expect(sheet.Schedules[1]).toContain(10.5)
    expect((await backend.load()).Schedules[0]).toMatchObject({ amount: 1050, nextDate: '2027-01-01', paused: false })
  })
  it('refuses to overwrite a newer change', async () => {
    await backend.append('Kids', [kid])
    const [mine] = (await backend.load()).Kids
    await backend.update('Kids', [{ ...mine, name: 'Theirs' }])
    await expect(backend.update('Kids', [{ ...mine, name: 'Mine' }])).rejects.toBeInstanceOf(ConflictError)
    expect((await backend.load()).Kids[0].name).toBe('Theirs')
  })
  it('copes with added, reordered columns and leaves them intact', async () => {
    sheet.Kids = [['notes', 'name', 'id', 'color', 'archived', 'updatedAt']]
    await backend.append('Kids', [kid])
    sheet.Kids[1][0] = 'hand-written'
    const [k] = (await backend.load()).Kids
    await backend.update('Kids', [{ ...k, name: 'New' }])
    expect(sheet.Kids[1].slice(0, 3)).toEqual(['hand-written', 'New', 'k'])
  })
  it('reads hand-typed dates and names the row of a bad value', async () => {
    await seedAllowance()
    sheet.Schedules[1][8] = 46388
    expect((await backend.load()).Schedules[0].nextDate).toBe('2027-01-01')
    sheet.Schedules[1][4] = 'ten'
    await expect(backend.load()).rejects.toThrow('Schedules tab, row 2: "amount"')
  })
  it('upgrades a spreadsheet from before currencies', async () => {
    await seedAllowance()
    for (const t of ['Accounts', 'Schedules'] as const) {
      const at = sheet[t][0].indexOf('currency')
      sheet[t] = sheet[t].map((row) => row.slice(0, at))
    }
    sheet.Transactions[0] = sheet.Transactions[0].slice(0, 11)
    const { data } = await sync(backend, '2027-01-08')
    expect(data.Schedules[0].currency).toBe('USD')
    expect(data.Transactions).toHaveLength(2)
    expect(sheet.Transactions[0].slice(11)).toEqual(['toAmount', 'originalAmount', 'originalCurrency', 'rate', 'rateDate'])
    expect(sheet.Schedules[0].at(-1)).toBe('currency')
  })
  it('reports an expired sign-in', async () => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 401 }))
    await expect(backend.load()).rejects.toBeInstanceOf(AuthError)
  })
})

describe('sync', () => {
  it('posts what is due once', async () => {
    await seedAllowance()
    const first = await sync(backend, '2027-02-01')
    expect(first.posted).toBe(6) // five allowances and January's interest
    expect((await sync(backend, '2027-02-01')).posted).toBe(0)
  })
  it('recovers when the save is cut off halfway', async () => {
    await seedAllowance()
    failNext = 'values:batchUpdate'
    await expect(sync(backend, '2027-01-08')).rejects.toThrow('boom')
    const { data } = await sync(backend, '2027-01-08')
    expect(data.Transactions).toHaveLength(2)
    expect(data.Schedules[0].nextDate).toBe('2027-01-15')
  })
  it('counts once when two devices post at the same moment', async () => {
    await seedAllowance()
    await Promise.all([sync(backend, '2027-01-08'), sync(backend, '2027-01-08')])
    expect((await backend.load()).Transactions).toHaveLength(2)
  })
})
