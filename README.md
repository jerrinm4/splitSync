# SplitSync

**Keep shared spending clear, from the first bill to the final balance.**

SplitSync is a shared expense tracker for trips, parties, weddings, gifts and homes. Record expenses, split costs, manage a shared wallet, and give everyone a clear view of what they paid and owe.

![SplitSync dashboard with a fictional Goa trip](docs/screenshots/dashboard.png)

## Features

- **Events and members:** any number of events of any kind, people suggested from earlier events, member groups, a list that filters by who owes or gets back, letters to jump through many names, and inactive members with preserved history.
- **Expected amounts:** set what each person should pay, for everyone or for groups such as "With alcohol" and "Without alcohol", when creating an event or later. See what is expected, paid and left for each person, group and event. Switch between **Per head** and **Actual cost** to see who still has to pay and who gets money back.
- **Messages for a group chat:** copy or send who has something left to pay, who gets money back, who already got it, who has to return event money, or who has paid. Balances can be per head or by actual cost. The message is shown first, with details if wanted.
- **Given money and own money:** give shared wallet money to someone who buys for the event. On each expense, choose whether that money or their own pocket paid, or split it. Their page shows both apart, with what was left after every entry, and one result. **Settle** clears it in one step. Who has money to spend is only shown to the owner and co-admins, never on the shared link.
- **Number board:** what to collect, what to give back, what is really in the wallet, what is still with people, and what is left when everyone has settled.
- **Spend limit:** on the event page, the amounts per head plus what sponsors gave, less what is spent, is what the event may still spend. Below it is the money that is really there, less what people paid extra: what can be spent now.
- **Sponsors:** someone who gives money to the event wallet, as often as they like and with a note each time, and is in no expense. Their money lowers everyone's share equally. Choose what they are called, and name them in the group message or leave them out.
- **Not taking part:** for someone who paid and did not come, or left early. Choose which costs stay theirs, and whether their money stays as a sponsor, goes back, or stays in part. The new amounts show before saving, and it can be undone.
- **Closing sheet:** one page for the end of an event, for the owner and co-admins: what it cost for each group, who still pays and who gets money back, and why, and whether everything adds up. Copy it as a message with or without names, or save it as a PDF.
- **Close an event:** expenses and sponsor money cannot change any more, and paying and giving back still work. It can be opened again.
- **Co-admin access:** choose what each co-admin may add, edit or delete, from presets such as Expenses only, Own expenses only or View only.
- **Flexible expenses:** equal or custom shares, one or multiple payers, wallet payments, private receipt images (JPEG/PNG/WebP, up to 10 MB before compression), categories, and paid or estimated costs.
- **Accurate balances:** integer paise, deterministic remainder handling, separate actual and estimated spending, and wallet refunds. **Settle** beside a person who owes money fills in who pays and how much.
- **Search and filters:** find descriptions, notes, payers, categories or amounts; filter by status, category, payer, included person and dates; see the matching total. Filters stay while the app is open, and the sort order is remembered.
- **Managing expenses:** a list by day with totals and spending against budget; who paid and each share in one tap; mark an estimate as paid; add the same one again with today's date; or select several to change their category, mark, export or delete them together. A deleted expense can be brought back for a few seconds.
- **Exports:** filtered CSV and printable PDF expense reports, with or without each person's share, also from the shared link; all-member balances, individual member statements, a JSON backup, and a ready-made group message about who has paid: everyone, only those who paid, or only those who still have to pay and how much, with each payment and its date if you want.
- **Sharing:** a read-only link with an optional PIN. It shows what is collected, spent and left, the amount per head of each group, every expense, and what each person paid and owes or gets back. Hide the people or the amount per head in the share window, or also show how each expense is split.
- **UPI collection:** send a separate payment link that opens a page made for paying one amount by UPI app, QR code or copied UPI ID, turned on or off independently of the shared expenses link and PIN. People can change the amount for themselves if you allow it. **UPI** also makes a ready-to-send image with the QR code, amount and payee, which you can download. Each group with its own amount has its own QR code and link, one has no amount, so people type it themselves, and you can type any other amount; swipe to switch between them. The app does not see or confirm payments.
- **Nothing typed is lost:** an expense you began is still there when you come back, with its photo, until you save it or press **Clear**.
- **Works offline:** saved events open without internet. You can create an event, add people and expenses, and move wallet money; everything waits on the device and is sent when it reconnects. Chrome and Edge, on Android and computers, also send it after the app is closed; iPhones do so the next time it is opened. One button always says whether everything is saved, how old the numbers are, and what is still waiting. The first login, sharing, co-admins, deleting a sent event and stored receipt images need internet.
- **Clear history:** who added, changed or deleted what, with old and new values.
- **Everyday usability:** made for phones first, with four tabs and an Add button in reach of your thumb, and a sidebar with two columns on large screens; dark at first, with a light theme or the same as your device; an installable app with a shortcut to add an expense; and new versions that install by themselves or ask first when something may be typed.
- **Safer changes:** validated split/payer totals, database access rules, conflicting-edit detection and protected member history.

## Screenshots

Captured from the running app with fictional data. Refresh them with `pnpm screenshots`.

### On your phone

<p>
  <img src="docs/screenshots/mobile-home.png" alt="The event page on a phone: wallet balance and who owes what" width="260">
  <img src="docs/screenshots/mobile-add.png" alt="Adding an expense on a phone" width="260">
  <img src="docs/screenshots/mobile-offline.png" alt="The wallet without internet, with one change waiting" width="260">
</p>

### Expenses

![Expense search, categories and export controls](docs/screenshots/expenses.png)

### Light theme

![Expense list in the light theme](docs/screenshots/expenses-light.png)

## Run locally

You need Node.js **22.20 or later**, pnpm **12.3.4**, and a Supabase project with the repository's migrations applied.

```sh
corepack enable
pnpm install --frozen-lockfile
```

Copy `.env.example` to `.env` and enter your public Supabase configuration:

```dotenv
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
```

Enable email authentication and allow `http://localhost:5173/trips` as an Auth redirect URL. Google sign-in is optional and requires provider configuration in Supabase.

```sh
pnpm dev
```

Open [localhost:5173](http://localhost:5173). Follow the [database setup and deployment guide](docs/deployment.md) for migrations, authentication and hosting.

**Existing installations:** apply all three September 26–28 migrations before deploying this frontend. They harden expense writes, protect financial history, and make receipts private. See the [upgrade steps](docs/deployment.md#updating-an-existing-installation).

## Typical workflow

1. Sign in and create an event. Add groups and an amount per person if people pay in advance.
2. Add members, choose their group, and add optional categories/budgets.
3. Add money if the group uses a shared wallet, and add sponsors if there are any.
4. Record an expense, choose the payer(s), and select each member's share.
5. Review member balances, filter expenses, or export a report.
6. Use **Share** to let others view the event and **UPI** to collect money. Download a backup from **Event settings**.

## Development commands

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Start the development server |
| `pnpm typecheck` | Check all application TypeScript projects |
| `pnpm lint` | Run Oxlint |
| `pnpm test` | Run money, date, validation, balance and export regressions |
| `pnpm test:db` | Apply every migration and test access/integrity in embedded PostgreSQL |
| `pnpm test:e2e` | Run Chromium, Firefox and WebKit functional, accessibility and layout checks |
| `pnpm test:installed` | Build the app and check it with its service worker: opening without internet, and sending changes after it is closed |
| `pnpm build` | Type-check and build production assets in `dist/` |
| `pnpm preview` | Preview the production build |
| `pnpm check` | Run lint, unit/database tests and the production build |
| `pnpm screenshots` | Regenerate the README screenshots and the pictures phones show when installing the app |
| `pnpm icons` | Redraw every icon and start screen from `public/icons/logo.svg` |

Install the test browsers once before running browser tests or screenshots:

```sh
pnpm exec playwright install chromium firefox webkit
```

CI runs the checks and browser tests for pushes and pull requests. The automated tests do not modify your live Supabase project. Staging checks are still needed for real Auth, Storage and PostgREST configuration.

## PDF reports

- **Expenses → Export → PDF report:** exports the current search/filter selection and sort order, or only the selected expenses. It includes paid/estimated totals, categories, notes and every payer's contribution. Tick **With each person's share** to add how every expense is split, on wide pages. The shared link has the same button, and offers the shares only when the link shows the split.
- **Members → Export:** exports all members with direct payments, net wallet deposits, paid expense shares and the amount each member owes or gets back.
- **Member profile → Export PDF:** creates an individual statement, with their own money, the wallet money they were given and what was left after each entry, and their share of each expense.

Reports include exact two-decimal amounts, INR symbols, generation time in UTC, repeating table headers and page numbers. Estimates are clearly labeled and excluded from current balances. Export errors can be retried from the dialog. PDFs are generated in your browser; no external PDF service receives the trip data.

The PDF module loads on demand. Bundled [Noto Sans fonts](public/fonts/OFL.txt) support the rupee symbol, Latin, Greek and Cyrillic text; other scripts and emoji may need additional fonts. These fonts are distributed under the SIL Open Font License. Receipts are not embedded in PDF reports.

![Expense PDF with totals, payer contributions and member shares](docs/screenshots/pdf-report.png)

To recreate sample reports with fictional data, run `CAPTURE_PDFS=1 pnpm test:e2e --project=chromium` (PowerShell: `$env:CAPTURE_PDFS='1'; pnpm test:e2e --project=chromium`). They are saved in the ignored `output/pdf/` directory. If port 4173 is busy, set `PLAYWRIGHT_PORT` to an unused port.

## Stack and structure

React · TypeScript · Vite · Supabase · TanStack Query/Router · Tailwind CSS · Radix UI · Zod · Vitest · Playwright

```text
src/
  app/                 Routing and providers
  components/          Expense forms, layout and UI primitives
  features/            Supabase queries and mutations
  lib/                 Money, balances, dates, validation and exports
  pages/               Trip, expense, member, wallet and shared views
  tests/               Regression tests
supabase/migrations/   Versioned database schema and policies
e2e/                   Browser tests and fictional fixtures
e2e-installed/         Tests of the installed app with its service worker
patches/               Small fix for the notification package
scripts/               Database verification, screenshots and icons
docs/                  Architecture, deployment and screenshots
```

## Scope and data handling

- Currency is currently **INR**. Values are stored as integer paise.
- The app keeps itself, your events and unsent changes on the device, so it opens and works without internet. Changes are sent while the app is open, and in Chrome and Edge also after it is closed. Signing out removes them from the device.
- JSON backup is an export format; automatic import/restore is not implemented. Receipt image files are not embedded.
- Receipts use a **private bucket** after the September 28 migration. Only the owner and admins can open them through links that expire after five minutes. Shared-trip visitors cannot view receipt images.
- Members with financial history can be marked as not taking part; individual deletion is blocked to preserve existing records.
- Earlier Git revisions contained credentials and local data. Read [Security](SECURITY.md) before publishing this repository.


## Documentation

[Release checklist](docs/release-checklist.md) · [UI audit](docs/ui-audit.md) · [Deployment and database setup](docs/deployment.md) · [Architecture](docs/architecture.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)
