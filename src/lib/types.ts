/** All money is held as integer cents. All dates are local calendar days, YYYY-MM-DD. */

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
  amount: number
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
  amount: number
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
