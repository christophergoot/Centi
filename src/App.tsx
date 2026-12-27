import { useCallback, useEffect, useMemo, useState } from 'react'
import { AccountPage, Home, Scheduled, Settings } from './components/Pages'
import { TransactionForm, type TransactionTarget } from './components/TransactionForm'
import { AuthError } from './lib/backend'
import { DemoBackend, resetDemo } from './lib/demo'
import { configured, forgetToken, getToken, hasToken, pickSheet, preloadSignIn, rememberEmail, signOut } from './lib/google'
import { createSheet, findSheets, shareSheet, SheetsBackend, whoAmI, type SheetFile } from './lib/sheets'
import { message, StoreProvider, useStore } from './store'

const SHEET_KEY = 'centi.sheet'
const DEMO_KEY = 'centi.demo-open'
const always = () => true

type Phase =
  | { at: 'signedOut' }
  | { at: 'choose'; user: string; found: SheetFile[]; invited: string }
  | { at: 'open'; user: string; sheetId: string }
  | { at: 'demo' }

const invitedSheet = () => new URLSearchParams(location.search).get('sheet') ?? ''
const clearInvite = () => history.replaceState(null, '', location.pathname + location.hash)

export function App() {
  const [phase, setPhase] = useState<Phase>(() => sessionStorage.getItem(DEMO_KEY) ? { at: 'demo' } : { at: 'signedOut' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const attempt = useCallback(async (work: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (e) {
      if (e instanceof AuthError) forgetToken()
      setError(message(e))
    }
    setBusy(false)
  }, [])

  const openSheet = useCallback((user: string, sheetId: string) => {
    localStorage.setItem(SHEET_KEY, sheetId)
    clearInvite()
    setPhase({ at: 'open', user, sheetId })
  }, [])

  const enter = useCallback(() => attempt(async () => {
    await getToken()
    const me = await whoAmI(getToken)
    rememberEmail(me.emailAddress)
    const user = me.displayName || me.emailAddress
    const invited = invitedSheet()
    const saved = localStorage.getItem(SHEET_KEY)
    if (saved && (!invited || invited === saved)) return openSheet(user, saved)
    const found = await findSheets(getToken)
    if (invited && found.some((f) => f.id === invited)) return openSheet(user, invited)
    setPhase({ at: 'choose', user, found, invited })
  }), [attempt, openSheet])

  useEffect(() => {
    if (!configured) return
    preloadSignIn().catch(() => {}) // Retried, with an error shown, when they press the button.
    if (hasToken() && !sessionStorage.getItem(DEMO_KEY)) void enter()
  }, [enter])

  const leave = useCallback(() => attempt(async () => {
    localStorage.removeItem(SHEET_KEY)
    const user = phase.at === 'open' ? phase.user : ''
    setPhase({ at: 'choose', user, found: await findSheets(getToken), invited: '' })
  }), [attempt, phase])

  const sheetId = phase.at === 'open' ? phase.sheetId : ''
  const backend = useMemo(
    () => (phase.at === 'demo' ? new DemoBackend() : sheetId ? new SheetsBackend(sheetId, getToken) : null),
    [phase.at, sheetId],
  )

  if (backend) {
    const demo = phase.at === 'demo'
    return (
      <StoreProvider key={sheetId} backend={backend} user={phase.at === 'open' ? phase.user : 'You'}
        canSync={demo ? always : hasToken} onLeave={() => void leave()}>
        <Shell demo={demo} sheetId={sheetId}
          onLeave={() => void leave()}
          onSignOut={() => {
            if (demo) {
              sessionStorage.removeItem(DEMO_KEY)
              resetDemo()
            } else {
              signOut()
              localStorage.removeItem(SHEET_KEY)
            }
            location.hash = ''
            setPhase({ at: 'signedOut' })
          }} />
      </StoreProvider>
    )
  }

  const problem = error && <p className="error" role="alert">{error}</p>

  if (phase.at === 'choose') {
    const pick = (id?: string) => void attempt(async () => {
      const file = await pickSheet(id)
      if (file) openSheet(phase.user, file.id)
    })
    return (
      <main className="gate">
        <h1>{phase.invited ? 'Open the shared ledger' : 'Choose your ledger'}</h1>
        {phase.invited ? (
          <>
            <p>Pick the spreadsheet in the next window. This gives Centi permission to use that one file.</p>
            <button className="primary" disabled={busy} onClick={() => pick(phase.invited)}>Pick the spreadsheet</button>
          </>
        ) : <p>Centi keeps everything in one Google spreadsheet that you own.</p>}
        {phase.found.map((f) => (
          <button key={f.id} className={phase.invited ? '' : 'primary'} disabled={busy} onClick={() => openSheet(phase.user, f.id)}>Open “{f.name}”</button>
        ))}
        <button className={phase.found.length || phase.invited ? '' : 'primary'} disabled={busy}
          onClick={() => void attempt(async () => openSheet(phase.user, (await createSheet(getToken)).id))}>
          Create a new spreadsheet
        </button>
        {!phase.invited && <button disabled={busy} onClick={() => pick()}>Open one shared with me</button>}
        {busy && <p role="status">Working…</p>}
        {problem}
      </main>
    )
  }

  return (
    <main className="gate">
      <p className="brand">Centi</p>
      <h1>Your kids' money, kept straight.</h1>
      <p>Track allowances, spending and savings for each kid in a Google spreadsheet you own.</p>
      <button className="primary" disabled={busy || !configured} onClick={() => void enter()}>
        {busy ? 'Signing in…' : 'Continue with Google'}
      </button>
      {!configured && <p className="hint">Google sign-in isn't set up on this copy of Centi yet. The README explains how.</p>}
      <button disabled={busy} onClick={() => { sessionStorage.setItem(DEMO_KEY, '1'); setPhase({ at: 'demo' }) }}>Try it with sample data</button>
      {problem}
    </main>
  )
}

function useHash() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const on = () => {
      setHash(location.hash)
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return hash.replace(/^#\/?/, '')
}

function Shell({ demo, sheetId, onLeave, onSignOut }: {
  demo: boolean; sheetId: string; onLeave: () => void; onSignOut: () => void
}) {
  const { data, syncing, error, posted, waiting, dismissPosted, refresh } = useStore()
  const [target, setTarget] = useState<TransactionTarget | null>(null)
  const route = useHash()
  const accountId = route.startsWith('account/') ? decodeURIComponent(route.slice(8)) : ''
  const link = (to: string, label: string) => (
    <a href={`#/${to}`} aria-current={route === to ? 'page' : undefined}>{label}</a>
  )
  return (
    <>
      <header className="top">
        <a className="brand" href="#/">Centi</a>
        <nav aria-label="Main">
          {link('', 'Kids')}
          {link('scheduled', 'Scheduled')}
          {link('settings', 'Settings')}
        </nav>
        <button className="primary" disabled={!data.Accounts.some((a) => !a.archived)}
          onClick={() => setTarget({ kind: 'new', accountId: accountId || undefined })}>New transaction</button>
      </header>
      <main className="page">
        {demo && <p className="notice">You're looking at sample data. Changes stay in this browser.</p>}
        {error && (
          <div className="error row spread" role="alert">
            <span>Showing the last loaded version. {error}</span>
            <button onClick={() => void refresh()}>Refresh</button>
          </div>
        )}
        {waiting && !error && (
          <div className="notice row spread" role="status">
            <span>Some scheduled transactions are waiting for an exchange rate. {waiting}</span>
            <button className="quiet" onClick={() => void refresh()}>Refresh</button>
          </div>
        )}
        {posted > 0 && (
          <div className="notice row spread" role="status">
            <span>{posted === 1 ? '1 transaction that came due was added.' : `${posted} transactions that came due were added.`}</span>
            <button className="quiet" onClick={dismissPosted}>Dismiss</button>
          </div>
        )}
        {accountId ? <AccountPage key={accountId} id={accountId} open={setTarget} />
          : route === 'scheduled' ? <Scheduled open={setTarget} />
          : route === 'settings' ? (
            <Settings sheetId={sheetId} onLeave={onLeave} onSignOut={onSignOut}
              onShare={(email) => shareSheet(getToken, sheetId, email)} />
          ) : <Home />}
        <p className="sync hint" aria-live="polite">{syncing ? 'Syncing…' : ''}</p>
      </main>
      {target && <TransactionForm target={target} onClose={() => setTarget(null)} />}
    </>
  )
}
