import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CURRENCIES, currencyName, guessCurrency } from '../lib/currency'
import { formatMoney, moneyParts } from '../lib/money'
import type { Data } from '../lib/types'

/** Cents sit raised beside the dollars. */
export function Money({ cents, currency, sign = false }: { cents: number; currency: string; sign?: boolean }) {
  const text = formatMoney(Math.abs(cents), currency)
  const parts = moneyParts(Math.abs(cents), currency)
  const fraction = parts.find((p) => p.type === 'fraction')?.value
  const whole = parts.filter((p) => p.type !== 'fraction' && p.type !== 'decimal').map((p) => p.value).join('')
  const mark = cents < 0 ? '−' : sign && cents > 0 ? '+' : ''
  return (
    <span className={`money ${cents < 0 ? 'neg' : sign ? 'pos' : ''}`}>
      <span className="sr">{mark + text}</span>
      <span aria-hidden="true">{mark + whole}{fraction && <span className="cents">{fraction}</span>}</span>
    </span>
  )
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    if (!el.open) el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose() }}>
      <header className="dialog-head">
        <h2>{title}</h2>
        <button type="button" className="quiet" onClick={onClose}>Close</button>
      </header>
      {children}
    </dialog>
  )
}

/** Asks for a second press before doing something destructive. */
export function ConfirmButton({ label, confirm, onConfirm, disabled }: {
  label: string; confirm: string; onConfirm: () => void; disabled?: boolean
}) {
  const [armed, setArmed] = useState(false)
  return (
    <button type="button" className="danger" disabled={disabled} onBlur={() => setArmed(false)}
      onClick={() => (armed ? onConfirm() : setArmed(true))}>
      {armed ? confirm : label}
    </button>
  )
}

export function accountLabel(data: Data, id: string): string {
  const account = data.Accounts.find((a) => a.id === id)
  const kid = data.Kids.find((k) => k.id === account?.kidId)
  return account ? `${kid?.name ?? 'Unknown'}: ${account.name}` : 'Unknown account'
}

export function CurrencySelect({ data, value, onChange, disabled }: {
  data: Data; value: string; onChange: (code: string) => void; disabled?: boolean
}) {
  const common = [...new Set([guessCurrency(), ...data.Accounts.filter((a) => !a.archived).map((a) => a.currency)])]
  const option = (c: string) => <option key={c} value={c}>{c} – {currencyName(c)}</option>
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} required>
      <optgroup label="Suggested">{common.map(option)}</optgroup>
      <optgroup label="All currencies">
        {[...CURRENCIES, ...(CURRENCIES.includes(value) ? [] : [value])].filter((c) => !common.includes(c)).map(option)}
      </optgroup>
    </select>
  )
}

export function AccountSelect({ data, value, onChange, exclude }: {
  data: Data; value: string; onChange: (id: string) => void; exclude?: string
}) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} required>
      <option value="" disabled>Choose an account</option>
      {data.Kids.map((k) => {
        const accounts = data.Accounts.filter(
          (a) => a.kidId === k.id && a.id !== exclude && (!a.archived || a.id === value),
        )
        return accounts.length > 0 && (
          <optgroup key={k.id} label={k.name}>
            {accounts.map((a) => <option key={a.id} value={a.id}>{accountLabel(data, a.id)}</option>)}
          </optgroup>
        )
      })}
    </select>
  )
}
