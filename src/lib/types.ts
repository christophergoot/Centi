/** All money is held as integer hundredths (see money.ts). All dates are local calendar days, YYYY-MM-DD. */

export interface Kid {
  id: string
  name: string
  color: string
  archived: boolean
  updatedAt: string
}

export type InterestPeriod = '' | 'weekly' | 'monthly'

export interface Account {
  id: string
  kidId: string
  name: string
  /** Three-letter code. Fixed once the account has been used. */
  currency: string
  /** Percent paid per period, e.g. 2 means 2%. */
  interestRate: number
  interestPeriod: InterestPeriod
  /** First day of the interest period that has not been paid yet. */
  interestFrom: string
  archived: boolean
  updatedAt: string
}

export type MoveType = 'credit' | 'debit' | 'transfer'
export type TxType = MoveType | 'interest'

/** A transfer is one row, so both sides always change together. */
export interface Transaction {
  id: string
  date: string
  type: TxType
  accountId: string
  toAccountId: string
  /** In the currency of `accountId`. */
  amount: number
  /** For transfers, what arrives, in the currency of `toAccountId`. */
  toAmount: number
  /** What was typed in, before any conversion. */
  originalAmount: number
  originalCurrency: string
  /** The exchange rate used, and the day it is from. Empty date when nothing was converted. */
  rate: number
  rateDate: string
  description: string
  scheduleId: string
  createdBy: string
  deleted: boolean
  updatedAt: string
}

export type Frequency = 'once' | 'weekly' | 'biweekly' | 'monthly'

export interface Schedule {
  id: string
  type: MoveType
  accountId: string
  toAccountId: string
  /** In `currency`; converted on each due date. */
  amount: number
  currency: string
  description: string
  frequency: Frequency
  /** Fixes the day of the month, so "the 31st" survives February. */
  anchorDate: string
  /** Next occurrence to post. Empty once the schedule has finished. */
  nextDate: string
  endDate: string
  paused: boolean
  deleted: boolean
  updatedAt: string
}

export interface Data {
  Kids: Kid[]
  Accounts: Account[]
  Transactions: Transaction[]
  Schedules: Schedule[]
}

export type Tab = keyof Data
export type Rec<T extends Tab> = Data[T][number]
