import { addDays, isDate } from './dates'
import { roundMoney } from './money'

export interface Rate {
  /** How much one unit of the first currency is worth in the second. */
  rate: number
  /** The day the rate is from, which can be earlier than the day asked for. */
  date: string
}
export type GetRate = (from: string, to: string, date: string) => Promise<Rate>

export class RateError extends Error {}

const usable = (r: unknown): r is number => typeof r === 'number' && Number.isFinite(r) && r > 0

async function getJson(url: string): Promise<any> {
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) })
  if (!res.ok) throw new Error(`${res.status} from ${new URL(url).host}`)
  return res.json()
}

/** Central bank rates. Days without one get the most recent earlier rate. */
async function frankfurter(from: string, to: string, date: string): Promise<Rate> {
  const q = new URLSearchParams({ date, base: from, quotes: to })
  const rows = await getJson(`https://api.frankfurter.dev/v2/rates?${q}`)
  const row = Array.isArray(rows) ? rows.find((r) => r?.base === from && r?.quote === to) : null
  if (!row || !usable(row.rate) || !isDate(row.date) || row.date > date) throw new Error('No rate')
  return { rate: row.rate, date: row.date }
}

/** Backup: an open dataset with one published file per day since March 2024. */
async function currencyApi(from: string, to: string, date: string): Promise<Rate> {
  const base = from.toLowerCase()
  let failure: unknown
  for (let back = 0; back < 4; back++) {
    const day = addDays(date, -back)
    const version = day.split('-').map(Number).join('.')
    try {
      const body = await getJson(`https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${version}/v1/currencies/${base}.min.json`)
      const rate = body?.[base]?.[to.toLowerCase()]
      if (usable(rate)) return { rate, date: day }
    } catch (e) {
      failure = e
    }
  }
  throw failure ?? new Error('No rate')
}

const known = new Map<string, Promise<Rate>>()

export const getRate: GetRate = (from, to, date) => {
  if (from === to) return Promise.resolve({ rate: 1, date })
  const key = `${from}>${to}@${date}`
  let found = known.get(key)
  if (!found) {
    found = frankfurter(from, to, date)
      .catch(() => currencyApi(from, to, date))
      .catch(() => {
        known.delete(key)
        throw new RateError(`Couldn't get a ${from} to ${to} exchange rate for ${date}. Check your connection and try again.`)
      })
    known.set(key, found)
  }
  return found
}

export interface Entered {
  originalAmount: number
  originalCurrency: string
}

/** Turns what was typed into what each account's balance changes by. */
export async function convert(entered: Entered, currency: string, toCurrency: string, date: string, rates: GetRate) {
  const { originalAmount, originalCurrency } = entered
  const [main, other] = await Promise.all([
    rates(originalCurrency, currency, date),
    toCurrency ? rates(originalCurrency, toCurrency, date) : null,
  ])
  const foreign = originalCurrency !== currency
  return {
    originalAmount,
    originalCurrency,
    amount: roundMoney(originalAmount * main.rate, currency),
    toAmount: other ? roundMoney(originalAmount * other.rate, toCurrency) : 0,
    rate: foreign ? main.rate : other?.rate ?? 1,
    rateDate: foreign ? main.date : toCurrency && originalCurrency !== toCurrency ? other!.date : '',
  }
}
