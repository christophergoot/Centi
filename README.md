# Centi

A web app for managing kids' money. Two parents sign in with Google and share one ledger, stored in a Google spreadsheet they own. There is no server.

- Several accounts per kid, with money in, money out, and transfers between any accounts
- One-time scheduled transactions and weekly, two-weekly or monthly repeats
- A currency for each account, and transactions in any currency, converted at that day's exchange rate
- Weekly or monthly interest, with its own rate on each account
- Edit or delete any past transaction

## Setup

### 1. Google Cloud

In [Google Cloud Console](https://console.cloud.google.com/):

1. Create a project.
2. Enable the **Google Sheets API**, **Google Drive API** and **Google Picker API**.
3. Set up the OAuth consent screen (Google Auth Platform):
   - Audience: **External**
   - Scope: `https://www.googleapis.com/auth/drive.file`
   - Publish it to **production**, or stay in testing and add both parents as test users.
4. Create an **OAuth client ID** of type *Web application*. Add these authorized JavaScript origins:
   - `https://centi.christophergoot.com`
   - `http://localhost:5173` (for local development)
5. Create an **API key** in the same project. Restrict it to the Google Picker API and to the website `https://centi.christophergoot.com/*` (plus `http://localhost:5173/*` for local development).

The `drive.file` scope only lets Centi see files it created or that you picked, not the rest of your Drive.

### 2. GitHub

1. **Settings → Secrets and variables → Actions → Variables**: add `VITE_GOOGLE_CLIENT_ID` and `VITE_GOOGLE_API_KEY`. Both end up in the public page, so they are variables rather than secrets. The restrictions above are what protect them.
2. **Settings → Pages**: set **Source** to **GitHub Actions**, and **Custom domain** to `centi.christophergoot.com`.
3. Push to `main`, or run the **Test and deploy** workflow by hand. Run it again if you change the variables.

### 3. Cloudflare

Add a DNS record to `christophergoot.com`:

| Type | Name | Target | Proxy status |
| --- | --- | --- | --- |
| CNAME | `centi` | `christophergoot.github.io` | DNS only |

Leave the proxy off so GitHub can issue the HTTPS certificate. When it has, turn on **Enforce HTTPS** in the Pages settings.

### 4. First use

1. Sign in and choose **Create a new spreadsheet**.
2. In **Settings**, share access with the other parent, then send them the invite link. They sign in and pick the shared spreadsheet once.

## How it behaves

- **Due transactions** are added the next time either parent opens the app, each with its original due date. Until then the spreadsheet doesn't include them.
- **Interest** is the rate times the average daily balance for the period. Monthly interest is paid on the 1st. Interest that has been paid isn't recalculated if you later edit older transactions, but you can edit the interest entry itself.
- **Currencies:** a new account suggests the local currency, guessed from the device's time zone. An account's currency can't change once it has been used.
- **Exchange rates** are for the transaction's date, or the most recent earlier day that has one. The rate and its date are saved with the transaction, so balances don't drift. Changing the amount, currency, account or date converts it again.
- **Rate sources:** [Frankfurter](https://frankfurter.dev) (central bank rates), with the [currency-api](https://github.com/fawazahmed0/exchange-api) dataset as a backup. Neither needs a key. They are sent only the currency codes and date, never amounts. If both are down, scheduled entries that need a rate wait until the next refresh.
- **Two parents at once:** if both edit the same item, the second save is refused rather than overwriting the first.
- **Deleting** marks a row as deleted instead of removing it, so a scheduled entry can't come back.
- **Editing the spreadsheet by hand** works, but keep the headings, IDs and tab names. You can add your own columns.
- Google sign-in lasts about an hour. After that, saving briefly opens the Google window again.

## Development

```sh
npm install
cp .env.example .env.local   # optional: sample data works without it
npm run dev
npm test
```

`src/lib/ledger.ts` holds the money rules, `src/lib/rates.ts` currency conversion, `src/lib/sheets.ts` the spreadsheet storage, and `src/lib/google.ts` sign-in.
