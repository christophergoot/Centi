const fmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export const formatMoney = (cents: number) => fmt.format(cents / 100)

/** Parses "12", "12.5", "$1,200.00". Returns null for anything that isn't a positive amount. */
export function parseMoney(text: string): number | null {
  const s = text.trim().replace(/^\$/, '')
  if (!/^(\d+|\d{1,3}(,\d{3})+)?(\.\d{0,2})?$/.test(s) || !/\d/.test(s)) return null
  const cents = Math.round(Number(s.replace(/,/g, '')) * 100)
  return cents > 0 ? cents : null
}

export const moneyInput = (cents: number) => (cents / 100).toFixed(2)
