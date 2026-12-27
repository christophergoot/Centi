import { AuthError, ConflictError, stamp, type Backend } from './backend'
import { decodeRows, encodeRow, fillCurrencies, missingColumns, SCHEMA, TABS, type Cell } from './schema'
import type { Data, Rec, Tab } from './types'

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets'
const DRIVE = 'https://www.googleapis.com/drive/v3'

export type TokenSource = () => Promise<string>

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

export async function call<R>(token: TokenSource, url: string, method = 'GET', body?: unknown): Promise<R> {
  const auth = await token()
  let res: Response
  try {
    res = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${auth}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new Error("Couldn't reach Google. Check your connection and try again.")
  }
  if (res.ok) return (await res.json()) as R
  if (res.status === 401) throw new AuthError('Your Google sign-in has expired. Try again to sign back in.')
  if (res.status === 429) throw new ApiError(429, 'Google is limiting requests right now. Wait a minute and try again.')
  const detail = await res.json().then((j) => j?.error?.message, () => '')
  throw new ApiError(res.status, detail || `Google returned an error (${res.status}).`)
}

export class SheetsBackend implements Backend {
  constructor(private id: string, private token: TokenSource) {}

  private async read(tabs: Tab[]): Promise<Cell[][][]> {
    const q = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: 'SERIAL_NUMBER' })
    tabs.forEach((t) => q.append('ranges', t))
    const res = await call<{ valueRanges: { values?: Cell[][] }[] }>(
      this.token, `${SHEETS}/${this.id}/values:batchGet?${q}`,
    )
    return res.valueRanges.map((r) => r.values ?? [])
  }

  async load(): Promise<Data> {
    const all = await this.read(TABS)
    return fillCurrencies(Object.fromEntries(TABS.map((t, i) => [t, decodeRows(t, all[i])])) as unknown as Data)
  }

  /** Adds any headings this version needs after the existing ones. */
  private async upgrade(tab: Tab, header: Cell[]): Promise<Cell[]> {
    const missing = missingColumns(tab, header)
    if (!missing.length) return header
    const full = [...header, ...missing]
    await call(this.token, `${SHEETS}/${this.id}/values:batchUpdate`, 'POST', {
      valueInputOption: 'RAW', data: [{ range: `${tab}!A1`, values: [full] }],
    })
    return full
  }

  async append<T extends Tab>(tab: T, records: Rec<T>[]) {
    if (!records.length) return
    const header = await this.upgrade(tab, (await this.read([`${tab}!1:1` as Tab]))[0][0] ?? [])
    // RAW keeps text as text, so a note like "=1+1" is never run as a formula.
    await call(
      this.token,
      `${SHEETS}/${this.id}/values/${tab}!A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      'POST',
      { values: records.map((r) => encodeRow(tab, { ...r, updatedAt: stamp() }, header)) },
    )
  }

  async update<T extends Tab>(tab: T, records: Rec<T>[]) {
    if (!records.length) return
    const [values] = await this.read([tab])
    const header = await this.upgrade(tab, values[0] ?? [])
    const idCol = header.indexOf('id')
    const stampCol = header.indexOf('updatedAt')
    const data = records.map((rec) => {
      const i = values.findIndex((row, n) => n > 0 && row[idCol] === rec.id)
      if (i < 0 || String(values[i][stampCol] ?? '') !== rec.updatedAt) throw new ConflictError()
      return { range: `${tab}!A${i + 1}`, values: [encodeRow(tab, { ...rec, updatedAt: stamp() }, header)] }
    })
    await call(this.token, `${SHEETS}/${this.id}/values:batchUpdate`, 'POST', { valueInputOption: 'RAW', data })
  }
}

export interface SheetFile {
  id: string
  name: string
}

/** Only returns files Centi created or was given access to through the picker. */
export async function findSheets(token: TokenSource): Promise<SheetFile[]> {
  const q = new URLSearchParams({
    q: "appProperties has { key='centi' and value='1' } and trashed=false",
    fields: 'files(id,name)',
    orderBy: 'modifiedTime desc',
  })
  return (await call<{ files: SheetFile[] }>(token, `${DRIVE}/files?${q}`)).files
}

export async function createSheet(token: TokenSource): Promise<SheetFile> {
  const name = 'Centi family ledger'
  const cell = (v: string) => ({ userEnteredValue: { stringValue: v }, userEnteredFormat: { textFormat: { bold: true } } })
  const res = await call<{ spreadsheetId: string }>(token, SHEETS, 'POST', {
    properties: { title: name },
    sheets: TABS.map((t) => ({
      properties: { title: t, gridProperties: { frozenRowCount: 1, rowCount: 1000, columnCount: 20 } },
      data: [{ startRow: 0, startColumn: 0, rowData: [{ values: Object.keys(SCHEMA[t]).map(cell) }] }],
    })),
  })
  await call(token, `${DRIVE}/files/${res.spreadsheetId}`, 'PATCH', { appProperties: { centi: '1' } })
  return { id: res.spreadsheetId, name }
}

export async function shareSheet(token: TokenSource, id: string, email: string) {
  await call(token, `${DRIVE}/files/${id}/permissions?sendNotificationEmail=true`, 'POST', {
    type: 'user', role: 'writer', emailAddress: email,
  })
}

export const whoAmI = async (token: TokenSource) =>
  (await call<{ user: { displayName: string; emailAddress: string } }>(
    token, `${DRIVE}/about?fields=user(displayName,emailAddress)`,
  )).user
