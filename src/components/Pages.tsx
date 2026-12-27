import { useState, type FormEvent } from 'react'
import { formatDate, today } from '../lib/dates'
import { balanceOf, interestPeriodEnd, resume, statement } from '../lib/ledger'
import { formatMoney } from '../lib/money'
import type { Account, Kid, Schedule, Transaction } from '../lib/types'
import { message, useStore } from '../store'
import { AccountForm, KidForm } from './PeopleForms'
import { FREQUENCIES, type TransactionTarget } from './TransactionForm'
import { accountLabel, Money } from './ui'

type Open = (t: TransactionTarget) => void

const interestText = (a: Account) =>
  `${a.interestRate}% a ${a.interestPeriod === 'weekly' ? 'week' : 'month'}`

export function Home() {
  const { data } = useStore()
  const [editing, setEditing] = useState<{ kid?: Kid; accountFor?: string } | null>(null)
  const kids = data.Kids.filter((k) => !k.archived)
  return (
    <>
      <h1 className="sr">Kids</h1>
      {kids.length === 0 && (
        <section className="empty">
          <h2>Who are you keeping track for?</h2>
          <p>Add a kid to give them their first account.</p>
          <button className="primary" onClick={() => setEditing({})}>Add a kid</button>
        </section>
      )}
      <div className="kids">
        {kids.map((k) => {
          const accounts = data.Accounts.filter((a) => a.kidId === k.id && !a.archived)
          const balances = accounts.map((a) => balanceOf(data.Transactions, a.id))
          // One total per currency: adding dollars to euros would need a rate that changes daily.
          const totals = new Map<string, number>()
          accounts.forEach((a, i) => totals.set(a.currency, (totals.get(a.currency) ?? 0) + balances[i]))
          return (
            <section key={k.id} className="kid" aria-labelledby={`kid-${k.id}`}>
              <header className={`kid-head c-${k.color}`}>
                <div>
                  <h2 id={`kid-${k.id}`}>{k.name}</h2>
                  <button className="on-color" onClick={() => setEditing({ kid: k })}>Edit<span className="sr"> {k.name}</span></button>
                </div>
                <div className="totals">{[...totals].map(([c, cents]) => <Money key={c} cents={cents} currency={c} />)}</div>
              </header>
              <ul className="list">
                {accounts.map((a, i) => (
                  <li key={a.id}>
                    <a className="item" href={`#/account/${encodeURIComponent(a.id)}`}>
                      <span>{a.name}{a.interestPeriod && <small>Earns {interestText(a)}</small>}</span>
                      <Money cents={balances[i]} currency={a.currency} />
                    </a>
                  </li>
                ))}
              </ul>
              <button className="quiet" onClick={() => setEditing({ accountFor: k.id })}>Add an account<span className="sr"> for {k.name}</span></button>
            </section>
          )
        })}
      </div>
      {kids.length > 0 && <button onClick={() => setEditing({})}>Add a kid</button>}
      {editing && (editing.accountFor
        ? <AccountForm kidId={editing.accountFor} onClose={() => setEditing(null)} />
        : <KidForm kid={editing.kid} onClose={() => setEditing(null)} />)}
    </>
  )
}

export function AccountPage({ id, open }: { id: string; open: Open }) {
  const { data } = useStore()
  const [editing, setEditing] = useState(false)
  const [limit, setLimit] = useState(50)
  const account = data.Accounts.find((a) => a.id === id)
  if (!account) return <section className="empty"><h1>Account not found</h1><a href="#/">Back to kids</a></section>
  const kid = data.Kids.find((k) => k.id === account.kidId)
  const lines = statement(data.Transactions, id)
  const upcoming = activeSchedules(data.Schedules).filter((s) => s.accountId === id || s.toAccountId === id)

  const converted = (t: Transaction) =>
    t.originalCurrency === account.currency ? ''
      : `${formatMoney(t.originalAmount, t.originalCurrency)}${t.rateDate ? `, rate from ${formatDate(t.rateDate)}` : ''}`
  const detail = (t: Transaction) => {
    if (t.type !== 'transfer') return ''
    return t.accountId === id ? `To ${accountLabel(data, t.toAccountId)}` : `From ${accountLabel(data, t.accountId)}`
  }
  return (
    <>
      <a className="back" href="#/">Back to kids</a>
      <header className={`account-head c-${kid?.color ?? 'blue'}`}>
        <div>
          <h1>{kid?.name}: {account.name}</h1>
          {!account.archived && <button className="on-color" onClick={() => setEditing(true)}>Edit<span className="sr"> account</span></button>}
        </div>
        <Money cents={lines[0]?.balance ?? 0} currency={account.currency} />
        {account.archived ? <p>This account is closed.</p> : account.interestPeriod && (
          <p>Earns {interestText(account)}, next paid {formatDate(interestPeriodEnd(account))}</p>
        )}
      </header>
      {!account.archived && (
        <div className="row">
          <button className="primary" onClick={() => open({ kind: 'new', type: 'credit', accountId: id })}>Money in</button>
          <button onClick={() => open({ kind: 'new', type: 'debit', accountId: id })}>Money out</button>
          <button onClick={() => open({ kind: 'new', type: 'transfer', accountId: id })}>Transfer</button>
        </div>
      )}
      {upcoming.length > 0 && (
        <section>
          <h2>Coming up</h2>
          <ScheduleList schedules={upcoming} open={open} />
        </section>
      )}
      <section>
        <h2>History</h2>
        {lines.length === 0 ? <p className="hint">No transactions yet. Add an opening balance with “Money in”.</p> : (
          <ul className="list card">
            {lines.slice(0, limit).map(({ tx, change, balance }) => (
              <li key={tx.id}>
                <button className="item" onClick={() => open({ kind: 'transaction', record: tx })}>
                  <span>{tx.description || 'No description'}
                    <small>{[formatDate(tx.date), detail(tx), converted(tx)].filter(Boolean).join(' · ')}</small>
                  </span>
                  <span className="figures"><Money cents={change} currency={account.currency} sign /><small>Balance <Money cents={balance} currency={account.currency} /></small></span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {lines.length > limit && <button onClick={() => setLimit(limit + 100)}>Show older</button>}
      </section>
      {editing && <AccountForm kidId={account.kidId} account={account} onClose={() => setEditing(false)} onClosed={() => { location.hash = '#/' }} />}
    </>
  )
}

const activeSchedules = (all: Schedule[]) =>
  all.filter((s) => !s.deleted && s.nextDate).sort((a, b) => a.nextDate.localeCompare(b.nextDate))

function ScheduleList({ schedules, open }: { schedules: Schedule[]; open: Open }) {
  const { data, save } = useStore()
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const toggle = async (s: Schedule) => {
    setBusy(s.id)
    setError('')
    try {
      await save('Schedules', s.paused ? resume(s, today()) : { ...s, paused: true })
    } catch (e) {
      setError(message(e))
    }
    setBusy('')
  }
  return (
    <>
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="list card">
        {schedules.map((s) => (
          <li key={s.id} className="with-action">
            <button className="item" onClick={() => open({ kind: 'schedule', record: s })}>
              <span>{s.description}
                <small>{accountLabel(data, s.accountId)}{s.type === 'transfer' && ` to ${accountLabel(data, s.toAccountId)}`}</small>
                <small>
                  {s.paused ? 'Paused' : `Next ${formatDate(s.nextDate)}`}
                  {s.frequency !== 'once' && `, ${FREQUENCIES[s.frequency].toLowerCase()}`}
                  {s.endDate && ` until ${formatDate(s.endDate)}`}
                </small>
              </span>
              {s.type === 'transfer' ? <Money cents={s.amount} currency={s.currency} /> : <Money cents={s.type === 'debit' ? -s.amount : s.amount} currency={s.currency} sign />}
            </button>
            {s.frequency !== 'once' && (
              <button className="quiet" disabled={busy === s.id} onClick={() => void toggle(s)}>
                {s.paused ? 'Resume' : 'Pause'}<span className="sr"> {s.description}, {accountLabel(data, s.accountId)}</span>
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  )
}

export function Scheduled({ open }: { open: Open }) {
  const { data } = useStore()
  const schedules = activeSchedules(data.Schedules)
  return (
    <>
      <h1>Scheduled</h1>
      {schedules.length === 0
        ? <p className="hint">Nothing scheduled. To set up an allowance, add a transaction and choose how often it repeats.</p>
        : <ScheduleList schedules={schedules} open={open} />}
    </>
  )
}

export function Settings({ sheetId, onShare, onLeave, onSignOut }: {
  /** Empty in the demo. */
  sheetId: string
  onShare: (email: string) => Promise<void>
  onLeave: () => void
  onSignOut: () => void
}) {
  const { data, save, user } = useStore()
  const [email, setEmail] = useState('')
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const link = `${location.origin}${location.pathname}?sheet=${sheetId}`
  const closed = data.Accounts.filter((a) => a.archived)
  const removed = data.Kids.filter((k) => k.archived)

  const attempt = async (work: () => Promise<void>, done: string) => {
    setBusy(true)
    setNote(null)
    try {
      await work()
      setNote({ ok: true, text: done })
    } catch (e) {
      setNote({ ok: false, text: message(e) })
    }
    setBusy(false)
  }
  const share = (e: FormEvent) => {
    e.preventDefault()
    void attempt(() => onShare(email.trim()), `Shared with ${email.trim()}. Now send them the link below.`)
  }
  return (
    <>
      <h1>Settings</h1>
      {note && <p className={note.ok ? 'success' : 'error'} role={note.ok ? 'status' : 'alert'}>{note.text}</p>}
      {sheetId && (
        <>
          <section>
            <h2>Other parent</h2>
            <p>Give them access to the spreadsheet. Google emails them a notice.</p>
            <form onSubmit={share}>
              <label className="field">Their Google account email
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </label>
              <button disabled={busy}>Share access</button>
            </form>
            <p>Then send them this link to open the same ledger:</p>
            <div className="row">
              <input className="link" readOnly value={link} aria-label="Invite link" onFocus={(e) => e.target.select()} />
              <button onClick={() => void attempt(() => navigator.clipboard.writeText(link), 'Link copied.')}>Copy link</button>
            </div>
          </section>
          <section>
            <h2>Your data</h2>
            <p>Everything is stored in <a href={`https://docs.google.com/spreadsheets/d/${sheetId}/edit`} target="_blank" rel="noreferrer">your Google spreadsheet</a>.</p>
          </section>
        </>
      )}
      {(closed.length > 0 || removed.length > 0) && (
        <section>
          <h2>Closed</h2>
          <ul className="list card">
            {removed.map((k) => (
              <li key={k.id} className="with-action"><span className="item">{k.name}</span>
                <button className="quiet" disabled={busy} onClick={() => void attempt(() => save('Kids', { ...k, archived: false }), `${k.name} is back.`)}>Restore<span className="sr"> {k.name}</span></button>
              </li>
            ))}
            {closed.map((a) => (
              <li key={a.id} className="with-action">
                <a className="item" href={`#/account/${encodeURIComponent(a.id)}`}>{accountLabel(data, a.id)}</a>
                <button className="quiet" disabled={busy} onClick={() => void attempt(
                  () => save('Accounts', { ...a, archived: false, interestFrom: a.interestPeriod ? today() : '' }), 'Account reopened.',
                )}>Reopen<span className="sr"> {accountLabel(data, a.id)}</span></button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h2>{sheetId ? 'Signed in' : 'Demo'}</h2>
        <p>{sheetId ? user : 'This is sample data, saved only in this browser.'}</p>
        <div className="row">
          {sheetId && <button onClick={onLeave}>Use a different spreadsheet</button>}
          <button onClick={onSignOut}>{sheetId ? 'Sign out' : 'Leave demo'}</button>
        </div>
      </section>
    </>
  )
}
