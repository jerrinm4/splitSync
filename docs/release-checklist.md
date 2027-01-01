# Release checklist

Use this before publishing the repository or deploying the app. Local verification does not change the hosted database or GitHub repository.

## Repository publication

- [ ] Rotate credentials that appeared in older commits, including OAuth and Supabase runtime credentials. Inspect historical database exports for private data.
- [x] Replace the development branch history with a single clean release commit.
- [ ] Address any older clones, forks, pull-request references and cached views containing sensitive data. See [Security](../SECURITY.md).
- [ ] Confirm `.env`, `client_secret_*.json`, `dump.sql`, and `supabase/.temp/` are absent from the committed tree. Keep `.env.example` with placeholders only, and only the public Supabase URL and publishable key in `.env.production`.
- [ ] Review `git diff --cached` and `git diff` before committing. Screenshots must use fictional data.
- [ ] Enable the GitHub quality-check workflow and require it before merging release changes.

## Database and storage

- [ ] Back up the database and receipt objects. Rehearse restoring the backup in a separate project.
- [ ] Review the Supabase migration dry run, then apply all pending migrations to staging. Follow [Deployment](deployment.md).
- [ ] Verify owner/co-admin access and reject an unrelated account. A shared visitor, even with the correct PIN, must be unable to mutate data or request receipt links.
- [ ] Upload and open a new receipt; open a legacy receipt. Check that `receipts.public` is false, public URLs fail, and signed URLs expire after 300 seconds.
- [ ] Verify multi-payer creation/editing, custom splits, wallet deposits/refunds, stale-edit rejection, and protected member deletion through the live API.
- [ ] Check existing data for invalid historical payer totals before using it for final settlement.

## App and hosting

- [ ] Run `pnpm check`, `pnpm test:e2e` and `pnpm test:installed` successfully. Review [UI audit](ui-audit.md).
- [ ] Complete a keyboard and screen-reader pass, browser zoom checks, and touch testing on actual iOS/Android devices.
- [ ] Verify email and optional Google authentication with production redirect URLs.
- [ ] Check CSV, JSON and all three PDF reports with representative data. Downloaded reports contain trip information.
- [ ] Deploy the migrated frontend over HTTPS; confirm deep-link refresh works.
- [ ] Verify install/update behavior of the PWA across two deployments and offline use on real phones: open a trip in airplane mode, add an expense with a photo, create a new event with two people, close the app, reconnect, and check that everything arrives once. Check that an app installed before gets the new icon and name, that the top bar clears the notch, and that pop-ups stay above the keyboard.
- [ ] On an Android phone with the installed app: turn on airplane mode, add an expense, close the app, turn airplane mode off and wait a few minutes. Check on another device that it arrived once, then open the app and check that it is still signed in.
- [ ] Edit the same expense on two devices, one of them offline. Check that "Needs attention" appears and that both Keep mine and Discard mine work.
- [ ] Make a small real UPI payment from the payment page by QR code and by the pay button, using the UPI apps your group uses. Check the payee, amount and note. Also download the QR image from **UPI** on a phone and scan it from another phone, also the one under **No amount**, and open the short payment link from a chat.
- [ ] Add money to the wallet, give part of it to a member, add an expense paid by that member that costs less, and take the rest back. Then let someone pay more than their share and give them back the difference. Check that both are settled on the Wallet, event and Members pages and on their own page, and that the shared link shows the same balances but not who has money to spend.
- [ ] Give a member money and add an expense that costs more. Check that the rest comes from their own pocket, change the two amounts by hand, and edit it to *Own pocket*. Then press **Settle** on their page and check both entries in the wallet history.
- [ ] Add money from one person that another one received, and check both pages.
- [ ] Compare the balances of a real event before and after the update. People who were given wallet money can have a different balance, because it was not counted before. Tell the group before collecting or giving back money.
- [ ] Add a sponsor and add their money twice with notes. Check that it is in the event wallet, that everyone's share is lower by the same amount and the amount per head is not, that they cannot be chosen in an expense, and the message with and without sponsors.
- [ ] Mark someone who paid as **Not taking part** in each way: did not come, left early, money back, and a part kept. Compare the amounts shown before saving with the Members page after it, then undo it.
- [ ] On the closing sheet, check that everything adds up, collect from one person and give back to another, and copy the message with and without names. Close the event, check that no expense can be added on a second device, and open it again.
- [ ] Open a shared link in a private window. Check that it is dark, that Collected less Spent is Left, that the amount per head and the people are the same as on the closing sheet, and that nothing opens. Then turn each switch in the share window off and on and check that the page follows.
- [ ] Create a party with two groups that have amounts, add people to each, and move one person to the other group. Check expected, paid and left on the event and Members pages, before and after adding money to the wallet.
- [ ] Sign in as a co-admin with "Expenses only", "Own expenses only" and "View only" in turn. Check that allowed changes save, other buttons are hidden, and a change queued offline before access was reduced goes to "Needs attention".
- [ ] Confirm that a co-admin cannot change the UPI ID, that the separate payment link works even with the shared expenses link off (and exposes no expenses), and that turning **Collect by UPI** off disables the payment link without affecting the shared expenses link.
- [ ] Confirm errors can be reported to the maintainer, and document the deployed version and rollback plan. Preserve private storage policies during rollback.

## Included in this change

Automated checks, fictional screenshots, private-receipt code/migration, UI fixes and repository cleanup are included. The development history is replaced by a clean release commit. Applying migrations to a hosted project, rotating provider credentials, cleaning retained external copies and deploying remain release actions for the project owner.
