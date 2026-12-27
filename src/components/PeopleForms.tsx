import { useState, type FormEvent } from 'react'
import { newId } from '../lib/backend'
import { guessCurrency } from '../lib/currency'
import { today } from '../lib/dates'
import { balanceOf } from '../lib/ledger'
import { formatMoney } from '../lib/money'
import type { Account, InterestPeriod, Kid } from '../lib/types'
import { message, useStore } from '../store'
import { ConfirmButton, CurrencySelect, Dialog } from './ui'

export const COLORS = ['plum', 'teal', 'rust', 'blue', 'green', 'bronze']

function useSave(onClose: () => void) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await work()
      onClose()
    } catch (e) {
      setError(message(e))
      setBusy(false)
    }
  }
  return { busy, error, run }
}

export function KidForm({ kid, onClose }: { kid?: Kid; onClose: () => void }) {
  const { data, add, save } = useStore()
  const { busy, error, run } = useSave(onClose)
  const [ids] = useState(() => [newId(), newId()])
  const [name, setName] = useState(kid?.name ?? '')
  const [color, setColor] = useState(kid?.color ?? COLORS[data.Kids.length % COLORS.length])
  const [first, setFirst] = useState('Spending')
  const [currency, setCurrency] = useState(guessCurrency)
  const hasAccounts = data.Accounts.some((a) => a.kidId === kid?.id && !a.archived)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      if (kid) return save('Kids', { ...kid, name: name.trim(), color })
      await add('Kids', { id: ids[0], name: name.trim(), color, archived: false, updatedAt: '' })
      await add('Accounts', {
        id: ids[1], kidId: ids[0], name: first.trim(), currency, interestRate: 0, interestPeriod: '', interestFrom: '',
        archived: false, updatedAt: '',
      })
    })
  }
  return (
    <Dialog title={kid ? `Edit ${kid.name}` : 'Add a kid'} onClose={onClose}>
      <form onSubmit={submit}>
        <label className="field">Name
          <input value={name} maxLength={40} pattern=".*\S.*" autoFocus={!kid} onChange={(e) => setName(e.target.value)} required />
        </label>
        {!kid && (
          <div className="pair">
            <label className="field">First account
              <input value={first} maxLength={40} pattern=".*\S.*" onChange={(e) => setFirst(e.target.value)} required />
            </label>
            <label className="field">Currency
              <CurrencySelect data={data} value={currency} onChange={setCurrency} />
            </label>
          </div>
        )}
        <fieldset className="swatches">
          <legend>Color</legend>
          {COLORS.map((c) => (
            <label key={c}>
              <input type="radio" name="color" checked={color === c} onChange={() => setColor(c)} />
              <span className={`swatch c-${c}`}><span className="sr">{c}</span></span>
            </label>
          ))}
        </fieldset>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row spread">
          <button className="primary" disabled={busy}>{busy ? 'Saving…' : kid ? 'Save' : 'Add kid'}</button>
          {kid && !hasAccounts && (
            <ConfirmButton label="Remove" confirm="Really remove?" disabled={busy}
              onConfirm={() => void run(() => save('Kids', { ...kid, archived: true }))} />
          )}
        </div>
        {kid && hasAccounts && <p className="hint">To remove {kid.name}, close all their accounts first.</p>}
      </form>
    </Dialog>
  )
}

export function AccountForm({ kidId, account, onClose, onClosed }: {
  kidId: string; account?: Account; onClose: () => void; onClosed?: () => void
}) {
  const { data, add, save } = useStore()
  const { busy, error, run } = useSave(onClose)
  const [id] = useState(newId)
  const [name, setName] = useState(account?.name ?? '')
  const [currency, setCurrency] = useState(() => account?.currency ?? guessCurrency())
  const [period, setPeriod] = useState<InterestPeriod>(account?.interestPeriod ?? '')
  const [rate, setRate] = useState(account?.interestRate ? String(account.interestRate) : '')

  const balance = account ? balanceOf(data.Transactions, account.id) : 0
  const scheduled = data.Schedules.some(
    (s) => !s.deleted && s.nextDate && (s.accountId === account?.id || s.toAccountId === account?.id),
  )
  // Old amounts would silently change meaning if the currency did.
  const used = data.Transactions.some((t) => t.accountId === account?.id || t.toAccountId === account?.id)
    || data.Schedules.some((s) => !s.deleted && (s.accountId === account?.id || s.toAccountId === account?.id))
  const r = Number(rate)
  const yearly = ((1 + r / 100) ** (period === 'weekly' ? 52 : 12) - 1) * 100

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const changed = period !== (account?.interestPeriod ?? '')
    const fields = {
      name: name.trim(),
      currency,
      interestPeriod: period,
      interestRate: period ? r : 0,
      interestFrom: !period ? '' : changed ? today() : account!.interestFrom,
    }
    void run(() => account
      ? save('Accounts', { ...account, ...fields })
      : add('Accounts', { id, kidId, ...fields, archived: false, updatedAt: '' }))
  }

  return (
    <Dialog title={account ? `Edit ${account.name}` : 'Add an account'} onClose={onClose}>
      <form onSubmit={submit}>
        <label className="field">Name
          <input value={name} maxLength={40} pattern=".*\S.*" autoFocus={!account} placeholder="Savings"
            onChange={(e) => setName(e.target.value)} required />
        </label>
        <label className="field">Currency
          <CurrencySelect data={data} value={currency} onChange={setCurrency} disabled={used} />
        </label>
        {used && <p className="hint">The currency can't change once an account has been used.</p>}
        <div className="pair">
          <label className="field">Interest
            <select value={period} onChange={(e) => setPeriod(e.target.value as InterestPeriod)}>
              <option value="">None</option>
              <option value="monthly">Paid monthly</option>
              <option value="weekly">Paid weekly</option>
            </select>
          </label>
          {period && (
            <label className="field">{period === 'weekly' ? 'Rate per week (%)' : 'Rate per month (%)'}
              <input type="number" inputMode="decimal" min="0.01" max="100" step="0.01" value={rate}
                onChange={(e) => setRate(e.target.value)} required />
            </label>
          )}
        </div>
        {period && (
          <p className="hint">
            {r > 0 && r <= 10 && `About ${yearly.toFixed(yearly < 10 ? 1 : 0)}% a year. `}
            Paid on the average daily balance{period === 'monthly' ? ', on the 1st of each month' : ', every 7 days'}.
            {account?.interestPeriod && period === account.interestPeriod && r !== account.interestRate && ' The new rate covers the whole current period.'}
            {account?.interestPeriod && period !== account.interestPeriod && ' Changing how often it is paid starts a new period today.'}
          </p>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row spread">
          <button className="primary" disabled={busy}>{busy ? 'Saving…' : account ? 'Save' : 'Add account'}</button>
          {account && balance === 0 && !scheduled && (
            <ConfirmButton label="Close account" confirm="Really close?" disabled={busy}
              onConfirm={() => void run(async () => { await save('Accounts', { ...account, archived: true }); onClosed?.() })} />
          )}
        </div>
        {account && (balance !== 0 || scheduled) && (
          <p className="hint">
            To close this account, {[balance !== 0 && `bring its ${formatMoney(balance, account.currency)} balance to zero`, scheduled && 'delete its schedules']
              .filter(Boolean).join(' and ')} first.
          </p>
        )}
      </form>
    </Dialog>
  )
}
