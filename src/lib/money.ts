/**
 * Every amount is an integer number of hundredths, whatever the currency, so
 * ¥500 is 50000. Currencies without cents are kept to whole units.
 */
const formats = new Map<string, Intl.NumberFormat>()
function format(currency: string) {
  let f = formats.get(currency)
  if (!f) formats.set(currency, (f = new Intl.NumberFormat('en-US', { style: 'currency', currency, ...digitLimit(currency) })))
  return f
}

const hasCents = (currency: string) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits !== 0
const digitLimit = (currency: string) => {
  const digits = hasCents(currency) ? 2 : 0
  return { minimumFractionDigits: digits, maximumFractionDigits: digits }
}

export const formatMoney = (amount: number, currency: string) => format(currency).format(amount / 100)
export const moneyParts = (amount: number, currency: string) => format(currency).formatToParts(amount / 100)

/** Rounds to the smallest amount the currency has. */
export function roundMoney(amount: number, currency: string): number {
  const unit = hasCents(currency) ? 1 : 100
  return Math.round(amount / unit) * unit
}

/** Parses "12", "12.5", "$1,200.00". Returns null for anything that isn't a positive amount. */
export function parseMoney(text: string, currency: string): number | null {
  const s = text.trim().replace(/^\p{Sc}\s*/u, '')
  if (!/^(\d+|\d{1,3}(,\d{3})+)?(\.\d{0,2})?$/.test(s) || !/\d/.test(s)) return null
  const amount = Math.round(Number(s.replace(/,/g, '')) * 100)
  return amount > 0 && roundMoney(amount, currency) === amount ? amount : null
}

export const moneyInput = (amount: number, currency: string) => (amount / 100).toFixed(hasCents(currency) ? 2 : 0)
