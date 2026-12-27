import { useEffect, useRef, useState, type ReactNode } from 'react'
import { formatMoney } from '../lib/money'
import type { Data } from '../lib/types'

/** Cents sit raised beside the dollars. */
export function Money({ cents, sign = false }: { cents: number; sign?: boolean }) {
  const text = formatMoney(Math.abs(cents))
  const mark = cents < 0 ? '−' : sign && cents > 0 ? '+' : ''
  return (
    <span className={`money ${cents < 0 ? 'neg' : sign ? 'pos' : ''}`}>
      <span className="sr">{mark + text}</span>
      <span aria-hidden="true">{mark + text.slice(0, -3)}<span className="cents">{text.slice(-2)}</span></span>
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
