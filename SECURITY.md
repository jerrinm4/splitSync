# Security

## Before publishing this repository

This release starts with a fresh, single-commit Git history. Local environment configuration, OAuth client credentials, database dumps, and Supabase runtime metadata are excluded from the tracked files; ignored local copies remain available.

Older development history contained credentials and local data. Rewriting the branch does not invalidate those credentials or erase existing clones, forks, pull-request references, or GitHub cached views. Rotate affected credentials with their providers and handle retained copies before publishing. See [GitHub's sensitive-data removal guidance](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository). Do not paste credentials into GitHub issues.

## Access and data

- Browser configuration uses a Supabase publishable/anonymous key. Authorization is enforced by database row-level security and RPC validation.
- The owner chooses what each co-admin may change: expenses (all, or only the ones they added), people and groups, categories, wallet, settings, and the shared link. The database checks every write; hiding buttons in the app is only for clarity. Shared links provide read access, optionally protected by a PIN.
- Every co-admin, including one with "View only", can see the whole event: history, receipts, and the current share link and PIN. Remove someone to stop them seeing it.
- Only the owner can add or remove co-admins, change their access, change the UPI ID, or delete the event.
- An access change applies on the server at once. A co-admin's device shows it after the next refresh; changes that are no longer allowed are refused.
- Share tokens and PINs are access credentials. Disable sharing to revoke link access. PIN protection does not include rate limiting; do not use short PINs as the sole protection for sensitive information.
- The short payment link holds the first 16 letters and digits of the share token. Whoever has it can also open the shared event, so treat it like the share link. It needs the same PIN and stops working when sharing is turned off.
- Receipt storage is **private after applying `20260928000001_private_receipts.sql`**. Storage SELECT policies allow only trip owners/admins. The UI requests a signed link on opening a receipt; it expires after 300 seconds. Shared-trip visitors cannot request receipt links, including visitors with a valid sharing PIN. A signed link is a temporary bearer credential: anyone holding it can use it until it expires. Removing an admin does not revoke an already-issued link immediately.
- Existing same-project public receipt URLs are converted to bucket paths by the viewer, so admins can open older receipts after the migration without rewriting expense rows. Previously downloaded copies cannot be revoked.
- CSV and JSON downloads contain trip information. JSON backups omit sharing credentials and account IDs, but include receipt references (bucket paths or legacy URLs). They do not contain signed links or image files. Keep downloads private.
- Trips are saved unencrypted in the browser's storage for offline use, including the share link and PIN and any changes waiting to sync. Signing out removes them. Sign out on shared devices, which needs internet, and use a device lock.
- Someone removed as a co-admin while offline can still see their saved copy until their device reconnects. The server rejects their waiting changes.
- Anyone who has the payment link can see the event name, UPI ID, and payee name while UPI collection is on, even when the shared expenses link is off or PIN-protected. It never exposes expenses, member balances, or `share_token`. The shared expenses page does not show UPI details.
- Activity history is limited to owners and admins. It records that a share link, payment link, or PIN changed, never the value.
- Members with financial records cannot be deleted individually. Disabling a member preserves their history. Deleting a whole trip still deletes its records.

## Reporting an issue

Report suspected security problems privately to the repository maintainer. Include reproduction steps with fictional data, affected versions, and the expected access boundary. Avoid opening public issues containing secrets or personal financial information.
