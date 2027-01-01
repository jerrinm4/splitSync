# Deployment and database setup

## Configure Supabase

1. Create a project for development or staging.
2. Apply every file in `supabase/migrations` in filename order. With the Supabase CLI, use `supabase link --project-ref <project-ref>` and review `supabase db push --dry-run` before `supabase db push`. Version 3 of the CLI uses a local database unless you add `--remote` to both.
3. Enable email authentication. Optionally configure Google OAuth in Supabase; the OAuth secret belongs in Supabase, never in the frontend repository.
4. In Auth URL Configuration, set the site URL and allow `<origin>/trips` for each environment, including `http://localhost:5173/trips` during development.
5. Copy `.env.example` to `.env`. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` from the project settings.
6. Start the app, sign in, create a trip, and verify an expense with two payers, wallet add/refund, sharing with a PIN, and a receipt upload.

The migrations create the `receipts` bucket and make it private. The frontend opens receipt images through short-lived signed links for owners/admins; see [Security](../SECURITY.md).

## Updating an existing installation

Back up the database first and validate the upgrade on staging. Apply these migrations in order **before** releasing this frontend:

1. `20260926000001_harden_expense_writes.sql`
2. `20260926000002_protect_financial_history.sql`
3. `20260928000001_private_receipts.sql`
4. `20261227000001_activity_details.sql`
5. `20261227000002_upi_collection.sql`
6. `20261227000003_event_kinds.sql`
7. `20261227000004_admin_permissions.sql`
8. `20261227000005_short_pay_links.sql`
9. `20261228000001_separate_pay_link.sql`
10. `20261229000001_group_amounts.sql`
11. `20261229000002_money_with_people.sql`
12. `20261230000001_person_wallets_and_sponsors.sql`
13. `20261231000001_given_and_own_money.sql`
14. `20270101000001_closing_sheet.sql` (after its frontend, see below)
15. `20270102000001_shared_overview.sql`

These migrations replace old expense RPC overloads, restrict payer and receipt mutations, remove shared-link delete access, validate trip membership, add display settings, prevent deletion of members with financial history, and correct wallet refund checks. The new edit form sends `p_expected_version` to detect concurrent edits.

The receipt migration changes the existing bucket to private without moving or deleting files. Existing public receipt URLs stop working. The new viewer extracts paths from same-project legacy URLs and signs them for authorized admins. External URLs require re-uploading the image. Deploy the updated frontend immediately after the migration so older clients do not keep requesting public URLs.

Verify on staging: upload as the owner; open as a co-admin; deny access to an unrelated account and a shared-link visitor; confirm the old public URL fails and the signed URL expires after five minutes. Do not roll back to a public bucket to work around a frontend issue.

The activity and UPI migrations add optional RPC parameters, history triggers and the `trip_upi_settings` table. The previous frontend keeps working after them, but this frontend cannot save expenses without them, so apply them first. Expenses deleted earlier were never recorded and cannot appear in the history.

The event kinds migration adds `trips.kind`, and existing trips stay trips. The previous frontend keeps working after it, but this frontend cannot create or edit events without it, so apply it first.

The group amounts migration adds two empty columns, `trip_member_groups.amount_paise` and `trips.per_head_paise`. The previous frontend keeps working after it, but this frontend cannot create events or groups without it, so apply it first.

The money with people migration adds the `cash_handovers` and `expense_cash` tables and an optional parameter on the expense RPCs. The previous frontend keeps working after it, and its edits keep the person saved on an expense, but this frontend cannot open events without it, so apply it first.

The person wallets and sponsors migration adds the empty column `trip_members.sponsor_label` and the function `shared_person_money()`. It changes no saved amounts. The previous frontend keeps working after it, but in this frontend shared links do not open and sponsors cannot be added without it, so apply it first. Some balances change with this frontend: money given to a person now counts against what they paid for, which older versions kept apart.

The given and own money migration adds the empty column `expense_cash.amount_paise` and lets more than one person use given money for an expense. It changes no saved amounts. The previous frontend keeps working after it, and its edits keep the part that was paid with given money. Until this frontend is live, balances on shared links can differ from what admins see, so release it soon after. Without the migration, this frontend saves the given part of a split expense as the payer's own money, so apply it first. Balances change again: given money and own money are separate, and each expense decides which one paid. Expenses that members added with the version before this one do not say so. Check those of people who had given money, and correct them by editing.

The closing sheet migration adds the empty columns `trips.closed_at` and `trips.share_show_split` and the triggers that lock a closed event, and replaces `shared_person_money()`. It changes no saved amounts. **Release its frontend first**, then apply the migration a few minutes later. That frontend works without it: it only hides **Close event** and the switch for the split. The previous frontend works with it too, except that its shared links would show wrong balances, because the shares are no longer sent to visitors. Two things change for existing events: sponsor money lowers the shares as soon as that frontend is live, and shared links show only the expenses until the next update.

The shared overview migration adds the switches `trips.share_show_people` and `trips.share_show_per_head`, both on, and the function `shared_overview()`. It changes no saved amounts. Apply it first: the previous frontend keeps working after it, and this frontend shows only the totals and the expenses on shared links without it. Existing shared links show the people, with what each paid and owes or gets back, and the amount per head as soon as this frontend is live. Turn them off in the share window where that is not wanted.

The permissions migration gives existing co-admins full access, so nothing changes for them until the owner chooses otherwise. The previous frontend keeps working after it, but it still shows every button; the database refuses what a co-admin may not do. Before the migration, this frontend opens events normally but cannot add co-admins or change their access.

Historical rows are not automatically rewritten. Review existing trips for mismatched payer totals, members from other trips, or expenses created through older broken multi-payer flows. Do not run the historical database dump as a deployment script.

## Build and host

Use Node.js 22.20.0 or newer and pnpm 12.3.4, as pinned in `.nvmrc` and `package.json`. Keep `pnpm-workspace.yaml` in the checkout so local and hosted installs use the same dependency-script policy.

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm exec playwright install chromium firefox webkit
pnpm test:e2e
pnpm test:installed
pnpm preview
```

`pnpm check` includes the production build. Publish `dist/` to a static host. Configure all application routes to fall back to `index.html`, and serve the site over HTTPS. `wrangler.jsonc` supplies the SPA fallback for Cloudflare Workers Static Assets; use that provider's deployment tooling after configuring the build environment.

The published app is built with the values in `.env.production`: the Supabase URL and the publishable key, which are public in every visitor's browser. **If you copied this project, replace both with your own first**, because they take priority over `.env` in a build. Never add a secret key to that file. A `VITE_*` build variable set at the host, such as Cloudflare's **Settings → Build → Variables and secrets**, takes priority over the file. A build without these values stops with an error, so the published version stays in place.

Vite embeds `VITE_*` variables at build time. Rebuild when changing the Supabase project. The app caches its shell through a service worker and prompts before installing a new version. Trips are saved on the device while online, and most changes made offline are sent when there is a connection again: in Chrome and Edge also while the app is closed, elsewhere when it is next open. See [Offline use](architecture.md#offline-use) for what still needs internet.

If a saved version cannot start, a small script in `index.html` removes the saved app files and loads the newest version from the server. It tries once by itself, then shows a **Try again** button. Trips, waiting changes and the login stay on the device.

Avoid long-lived caching of `index.html`, `sw.js` and the web manifest. Fingerprinted JavaScript/CSS assets can use immutable caching. Confirm that a refresh on `/trips/<id>/expenses` works after deployment.

### Dependency installation errors

If Cloudflare stops with `ERR_PNPM_IGNORED_BUILDS`, check which dependency the log names. The committed `pnpm-workspace.yaml` explicitly skips the `core-js` post-install script: the locked version only prints a donation message, and its polyfills work without that script. Deploy a commit containing this configuration and use `pnpm install --frozen-lockfile` for installation.

New dependency scripts still require review because `strictDepBuilds` remains enabled. When updating dependencies, inspect any newly reported scripts and record an explicit allow/deny decision in `allowBuilds`. See [pnpm build settings](https://pnpm.io/settings/build#allowbuilds).

## Release verification

Use the complete [release checklist](release-checklist.md) and [UI audit](ui-audit.md).

- `pnpm check` and `pnpm test:e2e` pass.
- Staging Auth callbacks, Storage uploads and PostgREST RPCs work with the migrated schema.
- A second unrelated account cannot read or edit another trip. A shared-link visitor can read but cannot write.
- A stale expense edit fails without replacing a newer edit.
- Both mobile and desktop views work, exports download, and the PWA update prompt appears on a second deployment.
- Credentials and private data from earlier Git history have been handled as described in [Security](../SECURITY.md).

Storage reference: [private buckets](https://supabase.com/docs/guides/storage/buckets/fundamentals), [access policies](https://supabase.com/docs/guides/storage/security/access-control), [signed downloads](https://supabase.com/docs/guides/storage/serving/downloads).

Reference: [Supabase migrations](https://supabase.com/docs/guides/deployment/database-migrations), [row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security), [database functions](https://supabase.com/docs/guides/database/functions), [PWA update prompts](https://vite-pwa-org.netlify.app/guide/prompt-for-update).
