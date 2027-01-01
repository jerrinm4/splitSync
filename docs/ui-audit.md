# UI and accessibility audit

This audit combines automated browser checks, keyboard interaction checks, and review of screenshots captured from the running app. Test data is fictional.

## Verification status — December 31, 2026

After given money and own money were separated, with *Paid with*, *Settle* and *Give back*:

- Unit tests: 262 passed. Database suite: all 37 migrations and access checks passed. Lint and the production build passed.
- Chromium, Firefox and WebKit: every test passed, on the built app. The 4 tests that need source files passed on the development server in all three. Three WebKit tests failed while Firefox was running beside them. Two had run out of time and passed by themselves; the third reloaded the page right after saving, and now opens the form like a person does. The 2 screenshot tests are skipped by design, and pulling down to refresh is tested in Chromium only.
- On the built app, WebKit needs `serviceWorkers: 'block'` in the Playwright settings. Otherwise the service worker sends the requests and the stand-in server never sees them.
- `e2e/drafts.spec.ts:106` needs the built app: after a reload, the development server cannot open another page without internet.
- **Installed app** (`pnpm test:installed`, Chromium only): 8 tests passed, including the update from the version before this one. One of them first failed on a busy computer, because it went online before its server was switched off; that order is corrected.
- Firefox is slow with the development server, which sends many separate files: in long runs on this computer some pages took over a minute and a few tests ran out of time. The same tests pass on the built app. CI uses the development server and tries a failed test twice more; its run must pass before a release is approved.
- The profile, *Paid with*, *Settle*, *Give back*, *Add money*, the board, the wallet page and both PDFs were also looked at with the amounts of a real event, at 360 pixels in the dark and light theme. The group message with payments is word for word the same as before given money was counted.
- Live Supabase, real phones and screen readers remain in the release checklist.

## Coverage

`e2e/accessibility.spec.ts` scans all 14 routes: trip list, create trip, dashboard, expenses, add/edit expense, members, member profile, wallet, activity, settings, shared trip, login and not-found page.

Each route is checked in these configurations:

| View | Palette | Viewport |
| --- | --- | --- |
| Dark desktop | Purple | 1440 × 1000 |
| Light desktop | Purple | 1440 × 1000 |
| Dark mobile | Purple | 320 × 740 |
| Light mobile | Yellow | 320 × 740 |
| Dark desktop | Yellow | 1440 × 1000 |

The suite is configured for Chromium, Firefox and WebKit using Playwright. WebKit coverage exercises that browser engine; it does not replace testing Safari on actual Apple hardware. Narrow viewports test reflow, not mobile operating-system behavior.

Axe checks use WCAG 2 A/AA, 2.1 A/AA, 2.2 AA and best-practice tags, with no rule exclusions. The tests also detect page errors and horizontal overflow. Reduced-motion mode keeps measurements stable and verifies the app's motion preference support.

`e2e/ui-states.spec.ts` covers category/group/member/wallet/sharing/export dialogs, edit/delete confirmations, empty views, request failure and retry, login errors and email confirmation, PIN failure/retry, private receipt failure/retry, offline notices, and mobile navigation focus trapping and restoration. Additional checks cover member management, expanded shared summaries and activity entries, long names, mobile submit placement, and receipt preview removal/reselection.

`e2e/offline-event.spec.ts` makes an event without internet, uses it, and checks that everything is sent once and in order; that a refused event holds back only what is inside it; and that it can be tried again, discarded or deleted. `e2e/redesign.spec.ts` covers the sync button, the default split, saving with one tap, the round Add button (never over the last row, and hidden where it does not belong), the home screen shortcut, switching events and following the device theme.

`e2e/polish.spec.ts` covers the animated messages (above an open pop-up, on the screen from the first moment, one at a time, Undo in time and too late), Settle, adding an expense again, the custom split and the menu. It also opens every page, the selection bar and the pop-ups at 320, 360, 390, 412 and 430 pixels and fails when a button, tab, chip or amount needs a second line.

`e2e/drafts.spec.ts` covers the unfinished expense: it is there after leaving, a reload and offline, with its photo; Clear and Undo; a copy beside it; people who are gone; and signing out. It also adds a photo like a person does and focuses every field on every page, because a hidden field once scrolled the whole page out of view.

`e2e/shared.spec.ts` covers the shared link: the totals, the amount per head of each group, the people, every switch in the share window, a closed event, an event without groups, a database without the update, and the dark theme until someone chooses light. The page and the share window are checked for contrast and width in both themes at 320 and 360 pixels.

The window for copying a message (left to pay, gets back, got back, who has paid) is covered in `e2e/events.spec.ts`, and its choices for actual cost and event money in `e2e/cash.spec.ts`.

`e2e/cash.spec.ts` covers money with people: giving, buying and taking back; which money paid (given, own pocket or both, by itself and typed, for one or several payers, after a reload, an edit and offline); Give back; Settle in one step, and when the server refuses half of it; money that someone else received; the spend limit on the event page; and what co-admins and the shared link may see.

The QR codes for each group and for a typed amount, with their links and the payment page behind them, are covered there too.

`e2e/members.spec.ts` covers the totals and groups that filter the list, Settle, the letters at the side (hidden at rest, usable with a thumb or the keyboard), and disabling someone in 80 expenses, which must be quick and change each expense once. `e2e/motion.spec.ts` runs with movement on: the old page keeps its place until the new one is there, no empty screen in between, Back returns to the same place, and pulling down refreshes.

All browser tests with sample data use Roboto, the font of Android phones, so text is measured the same on every computer.

`e2e-installed/installed.spec.ts` uses the built app with its service worker against a small local server: every page without internet, sending after the app is closed or left, renewing the login meanwhile, no sending after signing out, and updating from an older version.

`e2e/app.spec.ts` covers route protection, editing, search/CSV, JSON backup, all three PDF exports, PDF retry/pagination, shared read-only views and keyboard expansion of expense details.

## Fixes included

- Page changes no longer jump to the top of the old page or show an empty screen first.
- Disabling someone, or splitting many expenses again, no longer freezes the page: amounts are formatted with one shared formatter, the closed sync sheet does no work, and changes are saved and sent together.
- A change that is refused while its form is open is reported only there. Before, "1 change needs you" could stay on the screen although everything was saved.
- A message that comes while the last one is leaving stays (`patches/sileo`), and nothing in the menu is cut off with a wide font.
- Redesigned every page for phones first: at least 44-pixel controls and 12-pixel text, pop-ups that rise from the bottom and stay above the keyboard, and an Add button within reach of a thumb.
- Removed the offline bar. A sync button in the top bar always answers in words, never with colour alone, and short messages say what changed. They are read out by screen readers and stay while the mouse or the keyboard is on them.
- Improved text and status contrast in light/dark themes and opaque enough dialog surfaces.
- Added names for icon buttons, filters, checkboxes and form fields; corrected heading order and page landmarks.
- Added visible keyboard focus and a skip link. Mobile navigation now uses a focus-trapped dialog and restores focus when closed.
- Made narrow headers and dialog content wrap/scroll; kept action buttons visible without hover.
- Added recoverable load errors, receipt errors and sharing-save notifications.
- Prevented checkbox clicks from toggling twice through a parent click handler.
- Removed the receipt viewer from shared pages; owner/admin viewing now uses short-lived signed URLs.

## Run the checks

```sh
pnpm exec playwright install chromium firefox webkit
pnpm check
pnpm test:e2e
pnpm test:installed
```

Run just the UI audit with `pnpm exec playwright test accessibility ui-states`. Set `PLAYWRIGHT_PORT` if port 4173 is occupied. Failures save screenshots and traces under `test-results/`; route audit findings are written under `tmp/audit/`. These folders are ignored by Git. CI uploads failure screenshots/traces.

Refresh the documentation screenshots with `pnpm screenshots`. Review the images before committing them; the test fixture intercepts Supabase calls and does not access a live project.

## Manual checks before a public release

Automated results are evidence for the covered states, not a full accessibility certification. [Playwright's accessibility guide](https://playwright.dev/docs/accessibility-testing) explains the limits of automated scanning.

1. Navigate login, expense creation/editing, sharing and exports using only the keyboard. Check focus visibility, order, validation messages and return focus after closing dialogs.
2. Use NVDA with Firefox/Chrome and VoiceOver with Safari. Verify headings, amounts, member names, errors, status announcements and expanded sections make sense when read aloud.
3. Check browser zoom at 200% and 400%, high-contrast settings, and increased text size. Content and controls should remain reachable without overlapping.
4. On actual iOS/Android devices, check the on-screen keyboard, date picker, receipt upload, scrolling, safe areas, PDF download and PWA install/update.
5. Verify live authentication, storage permissions and failed-network behavior against staging using the [release checklist](release-checklist.md).

Keep an issue with reproduction steps and a screenshot for each remaining failure. Re-run the affected checks after a fix.
