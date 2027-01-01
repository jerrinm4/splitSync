# Architecture

SplitSync is a React + TypeScript single-page app built with Vite. TanStack Router handles navigation; TanStack Query loads and invalidates remote data. React Hook Form and Zod validate forms. Tailwind CSS and Radix primitives provide the interface. See [Interface](#interface).

Supabase provides authentication, PostgreSQL and receipt storage. The browser uses a public key and the signed-in user's session. No service-role key is required by the app.

## Interface

- **Colours** are CSS variables in `src/index.css`: surfaces (`background`, `card`, `popover`), and `positive`, `warning` and `negative` for money. Components never use a fixed palette colour, so every theme works. `src/lib/theme.ts` sets the theme; a small script in `index.html` does the same before the first paint.
- **Shared pieces** are in `src/components/ui`. `Select` is the phone's own picker with 16px text, because iPhones zoom into smaller fields. On phones `DialogContent` is a sheet at the bottom of the screen that stays above the keyboard (`src/lib/visible-area.ts`); on larger screens it is centred.
- **Frame:** `AppLayout` holds the top bar, the tabs and the round Add button on phones, and the sidebar on larger screens. `src/lib/event-pages.ts` is the one list of pages for both. A part of a page that needs the bottom of the screen for itself sets `data-covers-fab`, which hides the Add button.
- **Main card:** `Hero` (`src/components/ui/hero.tsx`) is the glowing card with the most important amount on the event, wallet, member and shared pages. It keeps its dark look in the light theme. Its amount shrinks to stay on one line.
- **Messages:** `toast()` in `src/hooks/use-toast.ts` shows animated messages with [Sileo](https://github.com/hiaaryan/sileo): below the top bar on phones, top right on larger screens. A new message takes the place of the last one. Messages about the connection never take the place of an Undo button, and Review and Update now stay until they are answered. A title over 34 characters moves below a short one. The animated part loads a second after the page; `Toaster` reads every message out itself, so this works before that and without it. `patches/sileo@0.1.6.patch` makes buttons inside a message reachable by keyboard and screen reader; check it when updating the package.
- **Lists** show an expense or a person the same way everywhere: `ExpenseLine`, `ExpenseDetails` and `MemberLine` are used by the event, expense, member and shared pages.
- **Icons:** `public/icons/logo.svg` is the only drawing. `pnpm icons` makes every other size, and the start screens, from it. File names stay the same so installed apps pick up a new icon.

## Data model

| Table | Purpose |
| --- | --- |
| `trips` | Owner, currency, dates, sharing and display settings, and the optional expected amount for everyone outside a group with its own amount |
| `trip_admins` | Additional signed-in trip managers and what each may change |
| `trip_members` | People taking part, including inactive members |
| `trip_member_groups` | Saved member selections, with an optional expected amount per head |
| `expenses` | Amount, date, status, payer source and receipt reference |
| `expense_splits` | Each member's share of an expense |
| `expense_payers` | Contributions from one or more paying members |
| `fund_transactions` | Money added to or refunded from the trip wallet |
| `cash_handovers` | Shared wallet money given to a person, or taken back |
| `expense_cash` | Which part of an expense was paid with given money, and by whom |
| `expense_categories` | Category labels, colors and estimated budgets |
| `audit_logs` | Who added, changed or deleted what, with values before and after |
| `trip_upi_settings` | One optional UPI request per trip: payee, amount, note and display switches |

## Money and dates

The app supports INR. All stored amounts use integer paise; formatting divides by 100 only at the display boundary. Equal splitting distributes remainder paise deterministically. Custom shares stay unchanged during editing and rounding resync.

A person's **own money** and wallet money they were **given** to buy for the event are kept apart. `personWallets` in `src/lib/cash.ts` works both out from paid, active expenses, and every page, PDF and message uses it. Each expense says which money paid:

| Amount | Meaning |
| --- | --- |
| Spent | The parts of expenses that were paid with given money |
| Given money left | Given minus taken back minus spent, never below zero |
| Own money | The parts paid from their own pocket, plus anything spent above the given money |
| Put in | Own money plus net additions to the shared wallet |
| Balance | Put in minus their expense shares |

A positive balance means money to receive; a negative one means money owed. To settle, someone hands over the given money that is left, plus what they still owe or less what they paid extra (`Position.settle` in `src/lib/expected.ts`). Someone who paid ₹3,550 of their own for ₹2,500 per head and has ₹7,250 of given money left hands over ₹6,200. Nothing of this is stored, so a wrong entry is corrected by the opposite one. All balances together always equal the money in the wallet plus what people have in hand. This is a balance summary, not a peer-to-peer settlement ledger.

The money in the wallet is additions minus refunds, paid wallet expenses and money given to people, plus what was taken back. Estimates appear in planning summaries and do not change actual balances. Display rounding does not change stored financial records.

`personWallets` and `inWallet` must give the same answers as `cash_left`, `shared_overview`, `shared_person_money` and `wallet_in_hand` in the database. `move_cash` and `remove_funds` refuse to use more than is in the wallet, or to take back more than a person has left.

| Button | Saved as |
| --- | --- |
| Add money | `fund_transactions` ADD. When another person received it, also `cash_handovers` GIVE to them |
| Give money | GIVE: wallet money to spend for the event |
| Give back | `fund_transactions` REMOVE: a person's own money, returned to them |
| Take back | RETURN: given money that is left |
| Settle | RETURN of all given money, then ADD or REMOVE for their own money |

The two records of one button are queued together and sent in order. If the server refuses one, the app says which one was not saved.

`moneyBoard` in `src/lib/expected.ts` compares what each person put in with what they should pay. **Per head** uses the larger of their expected amount and their share, so money paid in advance is not shown as money to return. **Actual cost** uses only their share. The choice is kept for each event on the device; events without expected amounts always use the actual cost. *To give back* leaves out what the person already has in hand. The line below the tiles is what the event has when everyone has settled. The tiles, member cards, filters and messages all use this one result.

`spendLimit` in `src/lib/spend-limit.ts` makes the *Spend limit* card on the event page. The limit is every amount per head, paid or not, plus what sponsors gave. *Actual money now* is the wallet and what people have, the same as *Remaining Balance* in the group message. Without what people paid extra, it is what can be spent now. It always uses the amounts per head, whatever view is chosen, and is hidden for events without them. Estimates are not counted.

An expense that one person paid completely with given money is a wallet expense with an `expense_cash` row and an empty `amount_paise`. Every other mix is a member expense, with one `expense_cash` row for each payer who used given money, holding that part. The app sends the part as `given_paise` in `p_payers`; `buyersOf` gives both parts of each payer, however it was saved. The form asks which money it was only for someone with given money left (`src/lib/paid-with.ts`). `update_expense` keeps the part when `given_paise` is not sent, and the person when `p_cash_member_id` is not sent, which is how older app versions behave. The group message shows only own money. Shared-link visitors can read neither `cash_handovers` nor `expense_cash`; see [The shared link](#the-shared-link).

A sponsor is a row in `trip_members` with a `sponsor_label`. They only add money to the event wallet: they are in no expense, have no expected amount and are not counted as people. Use `peopleOf` from `src/lib/sponsors.ts` wherever people are counted or chosen. Their money lowers the share of everyone who has one: `spreadSponsorMoney` in `src/lib/cash.ts` splits it equally, never more than a person's costs, and what is not needed stays in the wallet. `costs` is what someone's expenses come to, `sponsored` the part sponsors pay, and `share` what is left. The amount per head people are asked for does not change. `sponsored_parts()` in the database does the same for the shared link, and `pnpm test:db` compares both on random events. Someone who is already in an expense cannot be made a sponsor in the app. If two devices still cause that, the sponsor's card says so, because nobody would pay that share.

**Not taking part** (`src/features/members/taking-part.ts`) has no fields of its own. Someone who did not come is an inactive sponsor, or inactive without a share; someone who left early is inactive with a share. `leavingSteps` makes the changes and `afterSteps` applies them to a copy of the event, so the amounts in the window come from `moneyBoard` as well. The parts are saved in order: the expenses, the person, then money that goes back. When the server refuses a part, the next ones are not sent, and the message says what was saved.

`closingSheet` in `src/lib/closing.ts` has everything on the closing page, its message and its PDF. It always uses the actual cost. People of the same group who paid the same and have the same left to pay are one line. *Left at the end* is the wallet, plus what comes in, less what goes back; without rounding it is exactly the sponsor money nobody needed.

`trips.closed_at` says since when an event is closed. Triggers then refuse every change to expenses, their splits, payers and given parts, to sponsor money, and to who is a sponsor, also from an older app or a change that waited offline. Other payments still work. In the app `tripAccess` takes away the rights for expenses, and a closed event always shows the actual cost. Only someone who may change the settings can close or open an event.

Expected amounts (`trip_member_groups.amount_paise` and `trips.per_head_paise`) are targets. `src/lib/expected.ts` compares them with what each active member has put in. They never change splits or the wallet, and change what a person owes only in the **Per head** view. A person has one amount: saving a group with an amount takes its people out of other groups with an amount. The app does this, not the database, because offline changes arrive one at a time. If two co-admins still put someone in two such groups, the older group counts. Groups without an amount only pick people for a split and may overlap.

Expense dates are calendar dates. `toDateOnly` and `fromDateOnly` avoid conversion through UTC, which would shift local midnight in some time zones.

## The shared link

Visitors read the event, its expenses and its people under the policies for the link. Everything else comes from `shared_overview()`, which checks the link and PIN itself: what is collected and left, the amount per head of each group, and for each person what they paid with their own money, what they already got back and what their expenses come to. `personWallets` uses those costs when the splits are missing, so the balances are the same as for an admin. `src/tests/shared-overview.ts` works out the same with the code of the app, and `pnpm test:db` compares both on random events.

Three switches in the share window decide what visitors see, and the database keeps back the rest:

| Column of `trips` | At first | When it is off |
| --- | --- | --- |
| `share_show_people` | on | No people in `shared_overview()`, and `fund_transactions` cannot be read |
| `share_show_per_head` | on | No groups in `shared_overview()` |
| `share_show_split` | off | `expense_splits` cannot be read, and expenses and people do not open |

Visitors always see who paid an expense. They can also always read the row of the event, so `trips.per_head_paise`, the amount asked from everyone outside a group, is hidden on the page but not in the API. Amounts of groups are in `trip_member_groups`, which visitors cannot read.

`shared_person_money()` is for apps that were opened before `shared_overview()` existed. On a database without `shared_overview()` the page shows only the totals and the expenses.

## Writes and concurrency

Expense creation/update uses SQL RPCs so the expense, payer records, splits and audit entry change in one transaction. SQL validates authorization, member/category membership, duplicate members and exact totals. Updates can include the version observed when editing began; a mismatch raises an error.

Query invalidation refreshes the relevant trip after mutations. Shared-link clients have session persistence and automatic refresh disabled so they do not reuse an admin's authentication state. See [Security](../SECURITY.md) for the receipt and sharing model.

## Co-admin permissions

`trip_admins.permissions` lists what a co-admin may change. The owner may always do everything. `src/lib/permissions.ts` holds the same list, the presets and the wording; `pnpm test:db` fails if the app and the database disagree, and checks every preset and every single permission against real writes.

- **Database:** write policies call `can_on_trip(trip, permission)`, or `can_change_expense` where "only their own" is possible. The expense and wallet RPCs run as the caller, so the same policies apply to them.
- **Settings and sharing** are columns of one row, which a row policy cannot tell apart, so the `protect_trip_owner` trigger checks which columns changed. The `trips` UPDATE policy must stay open to every co-admin: the RPCs lock the trip with `SELECT ... FOR UPDATE`, which silently locks nothing when that policy refuses the row.
- **Shares and payers** can be written by someone who may edit the expense, or in the same transaction that creates it.
- **App:** the trip query includes `trip_admins`, so access is saved with the trip for offline use. `useTripAccess` decides which buttons to show. A saved copy without permissions shows them all and leaves the decision to the server.

## Offline use

`src/lib/offline` holds everything specific to working without internet.

- **Reading:** `cache.ts` saves the query cache in IndexedDB. While online, `useSaveTripsForOffline` also loads trips that were never opened. Signed receipt links and shared-link data are never saved; the shared query key contains the PIN.
- **Login:** `session.ts` keeps the last signed-in user, so an expired login that cannot be renewed offline does not close the app. Queries call `requireSession` first, because an anonymous request returns an empty list that would replace the saved trips.
- **New events:** an event gets its ID on the device and is usable at once. Until it is sent it exists only as a `trip.create` change; `localTrip` builds it from the waiting changes. If the server refuses it, everything in it waits too, and dropping it drops those changes. Its ID never changes, so links and open pages keep working after it is sent.
- **Writing:** hooks turn a change into an `Operation` (`operations.ts`). `outbox.ts` stores it in IndexedDB, then sends them in order, under a browser-wide lock. Changes to different expenses do not depend on each other, so up to six of those go at the same time; everything else goes one at a time. Changes that belong together, such as splitting 100 expenses again, use one `submitOperations` call: each save redraws the page, so saving them one by one would freeze a phone. `useTrip` shows waiting changes on top of the last server data, so a refresh cannot hide them.
- **Waiting:** a form closes as soon as its change is stored on the device; a later refusal goes to "Needs attention". `needsAnswer` lists the changes that wait for the server, such as withdrawals, money given to people and deletes, because it may refuse them for a reason the device cannot know. Changing several expenses at once waits too.
- **Repeats:** new rows get their ID on the device. `create_expense`, `add_funds`, `remove_funds` and `move_cash` use an idempotency key, and `update_expense` uses a mutation ID, so repeating a request whose reply was lost changes nothing.
- **Status:** `useSyncState` has the one answer to "is everything saved?": saved, sending, waiting, offline or needs attention. The sync button, the messages (`useSyncToasts`) and the sync sheet all use it.
- **Unfinished expenses:** `useExpenseDraft` keeps what is different from an untouched Add Expense form in `localStorage` with every change (`draft-storage.ts`), and its photo in IndexedDB, so leaving the page, a reload or a phone that closes the app behind its camera loses nothing. There is one per person, event and way to start, so a copy does not replace it. Saving, Clear, deleting the event and signing out remove it. People and categories that are gone by then are left out (`expense-draft.ts`).
- **Keeping it:** `src/lib/storage.ts` asks the browser not to clear saved data when the app is installed, or when changes are waiting without internet.
- **Messages:** a normal online save shows nothing. One lost request is tried again after 3 seconds without a message. "Waiting to sync" appears offline, after a second failure, or when a save takes over 10 seconds. Saves give up after 30 seconds, because one stuck request would hold up all later changes.
- **Conflicts:** expense edits and deletes carry the version they were based on. A mismatch goes to "Needs attention" with Keep mine or Discard mine. Members, categories, groups and trip settings have no version, so the last change to arrive wins.
- **Refusals:** if the server refuses a change while the form is open, the form shows the reason. If it was sent later, it goes to "Needs attention".

- **Taking back a deletion:** `submitWithUndo` stores the deletion with `sendAfter`, seven seconds later. Until then nothing is sent, and Undo removes it from the list. The next change sends it at once, because later changes wait behind it. When the app is closed in between, the service worker sends it, or the app does the next time.

### After the app is closed

`src/sw.ts` is the service worker. It saves the app's files on the device and, in Chrome and Edge, sends waiting changes when there is internet and no page is open.

- **When:** the page asks for it (`sendWhenClosed`) at every save, after a failed try, and when it goes to the background. The browser then wakes the worker, and tries again later when that fails. A page on the screen sends its own changes; the worker watches it for up to 20 seconds and takes over when it is closed before it is done. Safari and Firefox have no background sync, so nothing changes there.
- **Same rules:** `send-closed.ts` uses the same list, lock, request IDs and `sendOperation` as the page (`queue.ts`), so nothing is sent twice and a refused change goes to "Needs attention".
- **Saved copy:** the worker marks what it sent as `sent`. When the app opens, `settleSent` adds it to the saved events before the first page shows, so it is not missing without internet.
- **Login:** a worker cannot read `localStorage`, so `login-storage.ts` keeps a copy in IndexedDB, only in browsers that can use it. `localStorage` alone decides whether somebody is signed in. The copy counts only when it is a newer login of the same person, which happens when the worker renewed it.

`pnpm test:installed` builds the app and tests this with a stand-in server (`e2e-installed`). Set `INSTALLED_OLD_FOLDER` to a build of an older version, made with the same settings, to test an update from it.

The first login, deleting an event that was sent, the share link and PIN, co-admins and stored receipt images need internet.

## Movement

- **Changing pages:** the router uses the browser's View Transitions, so the old page stays until the new one is ready. `src/lib/page-moves.ts` says how a page follows another (beside it, on top of it, or a form from below) and when nothing moves: with reduced motion, under an open pop-up, or after an iPhone swipe that already moved the page. The movement itself is in `src/index.css`. Only `main` and the round Add button are part of it; the bars stand still. Browsers without support change pages at once. The other pages of an open event are loaded in a quiet moment (`src/app/event-page-files.ts`), so the first visit does not wait for a file.
- **Scrolling:** `AppLayout` moves to the top when the new page is shown, not when the address changes, and goes back to the old place after Back.
- **The scrolling box** of a page is `position: relative`, so hidden fields stay inside it. Otherwise focusing one scrolls the clipped box around it, and the page is out of view.
- **Pull to refresh:** `pull-to-refresh.tsx` changes two CSS values while a finger moves and draws nothing again. It says whether the page is up to date, the phone is offline, or the refresh failed.
- **Letters on the Members page:** `LetterSlider` shows while a list of 10 or more names scrolls or a thumb is on it. When hidden it does not catch taps.

## Activity history

Expense RPCs save a full `expense_snapshot` before and after each change. Triggers record expense deletion and changes to trips, members, categories, groups, admins and UPI settings. Share tokens and PINs are never recorded, only that they changed. `src/lib/activity.ts` turns each entry into a sentence and a list of changes. For edits made before this history existed, it recovers new values from the next edit or the current expense. An offline change is dated when it reaches the server.

## UPI collection

`src/lib/upi.ts` builds a `upi://pay` link from integer paise, and the QR code on the payment page holds the same link. The QR picture that people send or save leaves the amount out above ₹2,000: UPI apps limit personal QR codes opened from the gallery to that, so there people type the amount. Both are made in the browser; no payment service is involved. Personal links omit `mc` (matching standard personal QR codes; `mc=0000` causes apps like slice to disable wallet/card sources, and fake merchant MCCs violate NPCI rules). Because NPCI restricts P2P intent links and blocks RuPay credit cards on personal VPAs, the payment page highlights Copy UPI ID with instructions to pay from a bank account when an app blocks the link. An amount changed on the payment page stays in that page and is never saved. The **UPI** pop-up has a QR code and link for each amount: the one from the UPI settings, each group with its own amount, the rest, and any typed amount (`src/lib/upi-choices.ts`). None of this is stored. A link for another amount than the saved one ends in `?amount=`, and the payment page ignores a value that is not a possible amount. The choice without an amount leaves `am` out of the QR code and the pay button, and its link ends in `?amount=any`. `src/lib/upi-image.ts` draws the PNG in the **UPI** pop-up on a canvas from the picture QR code (`upiPictureLink`), so it works offline and with the shared link off. The payment link is `/p/` and the 16-character `trip_upi_settings.pay_token`, separate from `trips.share_token` and `trips.share_pin`; the `open_shared_payment` RPC returns only the event name and UPI details (or `upi: null` when collection is off), never expenses or `share_token`. Turning **Collect by UPI** on or off controls the payment link independently of the shared expenses link. Older `/p/` links derived from `share_token` still fall back to `open_pay_link` while sharing is on. The app cannot tell whether someone paid, so wallet additions stay manual. Whether a UPI app accepts a `upi://pay` intent link to a personal UPI ID or locks the amount is up to that app.

## Receipt storage

`src/lib/photo.ts` makes a photo small on the device as soon as it is chosen: a JPEG of at most 1920 pixels and about 1 MB, without hidden details such as the place. Private windows in Safari cannot keep files in IndexedDB, so `stored-file.ts` keeps the bytes there.

New uploads save a bucket-relative `trip-id/filename` path in the existing `receipt_url` column. `receiptPath` also accepts legacy public URLs from the configured Supabase origin. `ReceiptViewer` requests a 300-second signed URL only when opened and refreshes it while open. URLs stay in the query cache, never in the database or backups. Failed signing and image loading show a retry action. Storage RLS restricts reads to owners/admins; shared pages omit receipt actions.

## PDF reports

`src/lib/pdf.ts` uses jsPDF and AutoTable and loads only when exporting. Embedded Noto Sans fonts support INR symbols. Expense reports use the selected rows, and contain the shares only when asked for (`withShares`); balance and member reports share the app's calculation helpers. Reports are generated locally in the browser. Browser tests cover failed downloads, retry, filtered exports, multiple pages and expenses paid by a member who has no share in their cost.

## Tests and screenshots

- `src/tests`: money, date, form-validation, balance and export regressions.
- `scripts/test-database.mjs`: all SQL migrations plus authorization and integrity checks in embedded PostgreSQL. Auth and Storage platform schemas are simulated.
- `e2e`: Chromium, Firefox and WebKit tests against the real frontend with intercepted Supabase responses and fictional data. Axe checks cover routes and dialogs; keyboard, narrow layouts, error recovery, exports and private receipt links have regression coverage.
- `e2e-installed`: the built app with its service worker in Chromium, against a small local server: every page without internet, sending after the app is closed, renewing the login meanwhile, and updating from an older version.
- `pnpm screenshots`: repeatable desktop and mobile captures used in the README, and in `public/screenshots` for the install screen.

Browser fixtures do not exercise Supabase's live HTTP services. Use staging to verify provider configuration, OAuth, Storage and PostgREST before deployment.
