import { useEffect, useState, type FormEvent } from 'react'
import { newId } from '../lib/backend'
import { formatDate, nextOccurrence, today } from '../lib/dates'
import { guessCurrency } from '../lib/currency'
import { formatMoney, moneyInput, parseMoney } from '../lib/money'
import { convert, getRate } from '../lib/rates'
import type { Frequency, MoveType, Schedule, Transaction } from '../lib/types'
import { message, useStore } from '../store'
import { AccountSelect, ConfirmButton, CurrencySelect, Dialog } from './ui'

export type TransactionTarget =
  | { kind: 'new'; type?: MoveType; accountId?: string }
  | { kind: 'transaction'; record: Transaction }
  | { kind: 'schedule'; record: Schedule }

const TYPES: [MoveType, string][] = [['credit', 'Money in'], ['debit', 'Money out'], ['transfer', 'Transfer']]
export const FREQUENCIES: Record<Frequency, string> = {
  once: 'Does not repeat', weekly: 'Every week', biweekly: 'Every 2 weeks', monthly: 'Every month',
}

export function TransactionForm({ target, onClose }: { target: TransactionTarget; onClose: () => void }) {
  const { data, user, add, save } = useStore()
  const now = today()
  const record = target.kind === 'new' ? null : target.record
  const schedule = target.kind === 'schedule' ? target.record : null
  const isInterest = record?.type === 'interest'

  // Fixed for the life of the form, so retrying a failed save can't add it twice.
  const [id] = useState(newId)
  const [type, setType] = useState(record?.type ?? (target.kind === 'new' ? target.type : undefined) ?? 'credit')
  const [accountId, setAccountId] = useState(record?.accountId ?? (target.kind === 'new' ? target.accountId : undefined) ?? '')
  const [toAccountId, setToAccountId] = useState(record?.toAccountId ?? '')
  const entered = target.kind === 'transaction'
    ? { amount: target.record.originalAmount, currency: target.record.originalCurrency }
    : schedule && { amount: schedule.amount, currency: schedule.currency }
  const [amount, setAmount] = useState(entered ? moneyInput(entered.amount, entered.currency) : '')
  // Until someone picks a currency, it follows the chosen account.
  const [picked, setPicked] = useState(entered?.currency ?? '')
  const [description, setDescription] = useState(record?.description ?? '')
  const [date, setDate] = useState(target.kind === 'transaction' ? target.record.date : schedule?.nextDate ?? now)
  const [frequency, setFrequency] = useState<Frequency>(schedule?.frequency ?? 'once')
  const [endDate, setEndDate] = useState(schedule?.endDate ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const currencyOf = (account: string) => data.Accounts.find((a) => a.id === account)?.currency ?? ''
  const accountCurrency = currencyOf(accountId)
  const toCurrency = type === 'transfer' ? currencyOf(toAccountId) : ''
  const currency = picked || accountCurrency || guessCurrency()
  const converts = Boolean(accountCurrency && accountCurrency !== currency) || Boolean(toCurrency && toCurrency !== currency)
  const typed = parseMoney(amount, currency)

  const repeats = frequency !== 'once'
  const becomesSchedule = target.kind === 'schedule' || (target.kind === 'new' && (repeats || date > now))

  let dueNow = 0
  if (becomesSchedule && !schedule?.paused && date) {
    for (let d = date; d && d <= now && (!endDate || d <= endDate); d = nextOccurrence(date, frequency, d)) dueNow++
  }

  const [preview, setPreview] = useState('')
  const wantsPreview = converts && !becomesSchedule && typed !== null && accountCurrency && date && date <= now
  useEffect(() => {
    setPreview('')
    if (!wantsPreview) return
    let stale = false
    const timer = setTimeout(() => {
      convert({ originalAmount: typed, originalCurrency: currency }, accountCurrency, toCurrency, date, getRate).then(
        (c) => {
          if (stale) return
          const parts = [
            accountCurrency !== currency && formatMoney(c.amount, accountCurrency),
            toCurrency && toCurrency !== currency && `${formatMoney(c.toAmount, toCurrency)} arriving`,
          ].filter(Boolean)
          setPreview(`About ${parts.join(', ')}, using the rate from ${formatDate(c.rateDate)}.`)
        },
        (e) => !stale && setPreview(message(e)),
      )
    }, 300)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [wantsPreview, typed, currency, accountCurrency, toCurrency, date])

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

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (typed === null) return setError(`Enter an amount above zero that ${currency} allows, like ${moneyInput(1200, currency)}.`)
    if (type === 'transfer' && accountId === toAccountId) return setError('Choose two different accounts.')
    if (repeats && endDate && endDate < date) return setError('The end date is before the first date.')
    const shared = {
      accountId, description: description.trim(),
      toAccountId: type === 'transfer' ? toAccountId : '',
    }
    void run(() => {
      if (target.kind === 'transaction') return saveEntry(target.record)
      const move = type as MoveType
      const end = repeats ? endDate : ''
      if (schedule) {
        const moved = date !== schedule.nextDate || frequency !== schedule.frequency
        return save('Schedules', {
          ...schedule, ...shared, amount: typed, currency, type: move, frequency, nextDate: date, endDate: end,
          anchorDate: moved ? date : schedule.anchorDate,
        })
      }
      if (becomesSchedule) {
        return add('Schedules', {
          id, ...shared, amount: typed, currency, type: move, frequency, anchorDate: date, nextDate: date, endDate: end,
          paused: false, deleted: false, updatedAt: '',
        })
      }
      return saveEntry()
    })

    async function saveEntry(old?: Transaction) {
      // Rewording an entry keeps the rate it was made with.
      const same = old && old.originalAmount === typed && old.originalCurrency === currency && old.date === date
        && old.type === type && old.accountId === accountId && old.toAccountId === shared.toAccountId
      if (same) return save('Transactions', { ...old, ...shared })
      const amounts = await convert({ originalAmount: typed!, originalCurrency: currency }, accountCurrency, toCurrency, date, getRate)
      if (amounts.amount === 0 || (toCurrency && amounts.toAmount === 0)) {
        throw new Error('That amount is too small to convert. Enter a larger one.')
      }
      const entry = { ...shared, ...amounts, type, date }
      return old
        ? save('Transactions', { ...old, ...entry })
        : add('Transactions', { id, ...entry, scheduleId: '', createdBy: user, deleted: false, updatedAt: '' })
    }
  }

  const remove = () => void run(() =>
    target.kind === 'schedule'
      ? save('Schedules', { ...target.record, deleted: true })
      : save('Transactions', { ...(record as Transaction), deleted: true }))

  const title = target.kind === 'new' ? 'New transaction' : schedule ? 'Edit schedule' : isInterest ? 'Edit interest' : 'Edit transaction'

  return (
    <Dialog title={title} onClose={onClose}>
      <form onSubmit={submit}>
        {!isInterest && (
          <fieldset className="segments">
            <legend className="sr">Type</legend>
            {TYPES.map(([value, label]) => (
              <label key={value}>
                <input type="radio" name="type" checked={type === value} onChange={() => setType(value)} />
                <span>{label}</span>
              </label>
            ))}
          </fieldset>
        )}
        <div className="amount-row">
          <label className="field">Amount
            <input className="amount" inputMode="decimal" placeholder="0" autoComplete="off" autoFocus={!record}
              value={amount} onChange={(e) => setAmount(e.target.value)} required />
          </label>
          <label className="field">Currency
            <CurrencySelect data={data} value={currency} onChange={setPicked} disabled={isInterest} />
          </label>
        </div>
        {converts && (
          <p className="hint" role="status">
            {becomesSchedule ? 'Converted using the exchange rate on each date it is added.' : preview || 'Converted using the exchange rate on the transaction date.'}
          </p>
        )}
        {!isInterest && (
          <label className="field">{type === 'transfer' ? 'From' : 'Account'}
            <AccountSelect data={data} value={accountId} onChange={setAccountId} />
          </label>
        )}
        {type === 'transfer' && (
          <label className="field">To
            <AccountSelect data={data} value={toAccountId === accountId ? '' : toAccountId} onChange={setToAccountId} exclude={accountId} />
          </label>
        )}
        <label className="field">Description
          <input value={description} maxLength={200} onChange={(e) => setDescription(e.target.value)} required />
        </label>
        <div className="pair">
          <label className="field">{schedule ? 'Next date' : repeats ? 'First date' : 'Date'}
            <input type="date" value={date} max={target.kind === 'transaction' ? now : undefined}
              onChange={(e) => setDate(e.target.value)} required />
          </label>
          {target.kind !== 'transaction' && (
            <label className="field">Repeat
              <select value={frequency} onChange={(e) => setFrequency(e.target.value as Frequency)}>
                {Object.entries(FREQUENCIES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
          )}
        </div>
        {target.kind !== 'transaction' && repeats && (
          <label className="field">Ends (optional)
            <input type="date" value={endDate} min={date} onChange={(e) => setEndDate(e.target.value)} />
          </label>
        )}
        {becomesSchedule && date && (
          <p className="hint">
            {dueNow > 0
              ? `Adds ${dueNow} ${dueNow === 1 ? 'transaction' : 'transactions'} now${repeats ? ', then continues on schedule' : ''}.`
              : `Will be added on ${formatDate(date)}.`}
          </p>
        )}
        {target.kind === 'transaction' && target.record.scheduleId && (
          <p className="hint">Changes only this entry. To change future ones, edit the schedule.</p>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row spread">
          <button className="primary" disabled={busy}>{busy ? 'Saving…' : becomesSchedule && !schedule ? 'Schedule' : 'Save'}</button>
          {record && <ConfirmButton label="Delete" confirm="Really delete?" onConfirm={remove} disabled={busy} />}
        </div>
      </form>
    </Dialog>
  )
}
