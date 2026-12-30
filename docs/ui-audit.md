# UI and accessibility audit

This audit combines automated browser checks, keyboard interaction checks, and review of screenshots captured from the running app. Test data is fictional.

## Verification status — December 30, 2026

After the redesign of every page:

- Unit tests: 164 passed. Database suite: all 35 migrations and access checks passed. Lint and the production build passed.
- Chromium, Firefox and WebKit: 133 tests passed in each, on the built app; the 4 tests that need source files ran on the development server. The 2 screenshot tests are skipped by design.
- **Offline, with the built app:** opened once online, then every page opened again from nothing without a connection at 390 and 1440 pixels. An event and a member made offline survived a reload and were each sent once after reconnecting.
- Firefox is slow with the development server, which sends many separate files: in long runs on this computer some pages took over a minute and a few tests ran out of time. The same tests pass on the built app. CI uses the development server and tries a failed test twice more; its run must pass before a release is approved.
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

`e2e/offline-event.spec.ts` makes an event without internet, uses it, and checks that everything is sent once and in order; that a refused event holds back only what is inside it; and that it can be tried again, discarded or deleted. `e2e/redesign.spec.ts` covers the sync button and strip, the default split, saving with one tap, the round Add button (never over the last row, and hidden where it does not belong), the home screen shortcut, switching events and following the device theme.

`e2e/app.spec.ts` covers route protection, editing, search/CSV, JSON backup, all three PDF exports, PDF retry/pagination, shared read-only views and keyboard expansion of expense details.

## Fixes included

- Redesigned every page for phones first: at least 44-pixel controls and 12-pixel text, pop-ups that rise from the bottom and stay above the keyboard, and an Add button within reach of a thumb.
- Replaced the yellow offline bar with a calm line, and added a sync button that always answers in words, never with colour alone.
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
