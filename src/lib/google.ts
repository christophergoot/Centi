/** Google sign-in and file picker. Everything runs in the browser; there is no server. */

const env = import.meta.env
export const CLIENT_ID: string = env.VITE_GOOGLE_CLIENT_ID ?? ''
const API_KEY: string = env.VITE_GOOGLE_API_KEY ?? ''
export const configured = Boolean(CLIENT_ID && API_KEY)

// Limits Centi to files it creates or the user picks, never the rest of their Drive.
const SCOPE = 'https://www.googleapis.com/auth/drive.file'
const TOKEN_KEY = 'centi.token'
const HINT_KEY = 'centi.email'

declare global {
  interface Window {
    // Google ships these as untyped globals.
    google?: any
    gapi?: any
  }
}

const scripts = new Map<string, Promise<void>>()
function script(src: string): Promise<void> {
  let p = scripts.get(src)
  if (!p) {
    p = new Promise<void>((resolve, reject) => {
      const el = document.createElement('script')
      el.src = src
      el.onload = () => resolve()
      el.onerror = () => {
        scripts.delete(src)
        el.remove()
        reject(new Error("Couldn't load Google sign-in. Check your connection or ad blocker, then try again."))
      }
      document.head.append(el)
    })
    scripts.set(src, p)
  }
  return p
}

/** Load ahead of time so the sign-in popup opens directly from the click. */
export const preloadSignIn = () => script('https://accounts.google.com/gsi/client')

interface Token {
  value: string
  expires: number
}

function stored(): Token | null {
  try {
    const t = JSON.parse(sessionStorage.getItem(TOKEN_KEY) ?? 'null') as Token | null
    return t && t.expires > Date.now() + 60_000 ? t : null
  } catch {
    return null
  }
}

export const hasToken = () => stored() !== null
export const forgetToken = () => sessionStorage.removeItem(TOKEN_KEY)
export const rememberEmail = (email: string) => localStorage.setItem(HINT_KEY, email)

export function signOut() {
  const t = stored()
  forgetToken()
  localStorage.removeItem(HINT_KEY)
  if (t) window.google?.accounts.oauth2.revoke(t.value)
}

let pending: Promise<string> | null = null

/** Returns a valid token, opening Google's popup if the last one ran out (they last an hour). */
export function getToken(): Promise<string> {
  const t = stored()
  if (t) return Promise.resolve(t.value)
  pending ??= requestToken().finally(() => (pending = null))
  return pending
}

async function requestToken(): Promise<string> {
  await preloadSignIn()
  return new Promise((resolve, reject) => {
    const oauth2 = window.google.accounts.oauth2
    oauth2
      .initTokenClient({
        client_id: CLIENT_ID,
        scope: SCOPE,
        login_hint: localStorage.getItem(HINT_KEY) ?? undefined,
        callback: (r: any) => {
          if (r.error) return reject(new Error(r.error_description || 'Google sign-in failed. Try again.'))
          if (!oauth2.hasGrantedAllScopes(r, SCOPE)) {
            return reject(new Error('Centi needs the Google Drive permission to save your data. Sign in again and tick its box.'))
          }
          sessionStorage.setItem(TOKEN_KEY, JSON.stringify({ value: r.access_token, expires: Date.now() + Number(r.expires_in) * 1000 }))
          resolve(r.access_token)
        },
        error_callback: (e: any) =>
          reject(new Error(e.type === 'popup_failed_to_open'
            ? 'Your browser blocked the Google sign-in window. Allow pop-ups for this site and try again.'
            : 'Google sign-in was closed before it finished.')),
      })
      .requestAccessToken({ prompt: '' })
  })
}

/** Picking a file is what grants Centi access to a sheet the other parent shared. */
export async function pickSheet(fileId?: string): Promise<{ id: string; name: string } | null> {
  const token = await getToken()
  await script('https://apis.google.com/js/api.js')
  await new Promise<void>((resolve, reject) =>
    window.gapi.load('picker', { callback: resolve, onerror: () => reject(new Error("Couldn't load Google's file picker.")) }),
  )
  const { picker } = window.google
  const view = new picker.DocsView(picker.ViewId.SPREADSHEETS)
  view.setMode(picker.DocsViewMode.LIST)
  if (fileId) view.setFileIds(fileId)
  return new Promise((resolve) => {
    new picker.PickerBuilder()
      .setAppId(CLIENT_ID.split('-')[0])
      .setDeveloperKey(API_KEY)
      .setOAuthToken(token)
      .setTitle('Choose the shared Centi spreadsheet')
      .addView(view)
      .setCallback((r: any) => {
        if (r.action === picker.Action.PICKED) resolve({ id: r.docs[0].id, name: r.docs[0].name })
        else if (r.action === picker.Action.CANCEL) resolve(null)
      })
      .build()
      .setVisible(true)
  })
}
