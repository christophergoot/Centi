import type { Frequency } from './types'

const DAY = 86_400_000
const pad = (n: number) => String(n).padStart(2, '0')

// Calendar days are handled as UTC midnights so daylight saving can't shift them.
const toMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`)
const fromMs = (ms: number) => new Date(ms).toISOString().slice(0, 10)

export function today(now = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export const isDate = (s: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(toMs(s)) && fromMs(toMs(s)) === s

export const addDays = (iso: string, n: number) => fromMs(toMs(iso) + n * DAY)
export const daysBetween = (a: string, b: string) => Math.round((toMs(b) - toMs(a)) / DAY)

const monthIndex = (iso: string) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1

function inMonth(index: number, day: number): string {
  const y = Math.floor(index / 12)
  const m = index % 12
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  return `${y}-${pad(m + 1)}-${pad(Math.min(day, last))}`
}

export const firstOfNextMonth = (iso: string) => inMonth(monthIndex(iso) + 1, 1)

/** The occurrence after `current`, or '' when there is none. */
export function nextOccurrence(anchor: string, frequency: Frequency, current: string): string {
  switch (frequency) {
    case 'once':
      return ''
    case 'weekly':
      return addDays(current, 7)
    case 'biweekly':
      return addDays(current, 14)
    case 'monthly':
      return inMonth(monthIndex(current) + 1, Number(anchor.slice(8)))
  }
}

/** Google Sheets stores hand-typed dates as days since 1899-12-30. */
export const fromSheetSerial = (n: number) => fromMs(Date.UTC(1899, 11, 30) + Math.floor(n) * DAY)

export function formatDate(iso: string, now = today()): string {
  const d = new Date(toMs(iso))
  const sameYear = iso.slice(0, 4) === now.slice(0, 4)
  return d.toLocaleDateString('en-US', {
    timeZone: 'UTC',
    weekday: sameYear ? 'short' : undefined,
    month: 'short',
    day: 'numeric',
    year: sameYear ? undefined : 'numeric',
  })
}
