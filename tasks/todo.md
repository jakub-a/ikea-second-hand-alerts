# Task Plan Template

Use this for medium/high-risk work where explicit planning is helpful.

## Context
- Goal:
- Scope in:
- Scope out:
- Constraints:

## Plan
- [ ] Step 1:
- [ ] Step 2:
- [ ] Step 3:

## Evidence
- Tests/checks run:
- Behavior validation:
- Logs reviewed:

## Review Notes
- What changed:
- Why:
- Risks:
- Rollback plan:

## Latest Completed Example
- Goal: Notification reliability hardening.
- Scope in: worker matching, debug telemetry, integration tests, notification smoke coverage, canary workflow, docs.
- Key completed steps:
  - [x] Unicode/diacritic-safe keyword matching in worker
  - [x] `/api/run-alerts?dryRun=1&debug=1` summary mode
  - [x] Worker notification integration tests
  - [x] Notification-focused Playwright smoke tests
  - [x] Daily non-blocking canary workflow

## Current Task
- Goal: Reliable per-alert "New items" state on app open + harden notification deep-link to Alerts.
- Scope in: startup snapshot diff, alert badge UX, alert-open clear behavior, deterministic newest-first ordering, deep-link guard.
- Scope out: worker API contract changes and push infrastructure re-architecture.
- Plan:
  - [x] Add startup snapshot diff and per-alert `hasNewItems` semantics in web app state.
  - [x] Render right-aligned blue `New items (N)` badge and clear on alert open.
  - [x] Enforce newest-to-oldest sorting using timestamp-first fallback logic.
  - [x] Harden service-worker click handling to ensure Alerts deep-link.
  - [x] Run local validation (`test` + `build`) and document risks/rollback notes.

## Current Task
- Goal: Sync Listing page UI to updated Figma design (file `hvn6aDKqsy043dhE6P0fxz`, frame `4:4`).
- Scope in: listing-only layout/styling updates (hero block, search row, results heading/actions, product-card density/typography), no alert/settings flow changes.
- Scope out: worker/API logic and notification backend behavior.
- Plan:
  - [x] Fetch Figma design context + screenshot and map visual deltas.
  - [x] Update listing page JSX/CSS to match new composition and spacing.
  - [x] Preserve existing app behavior while aligning visuals (search/open links/alerts actions).
  - [x] Run local validation (`test` + `build`) and capture rollback notes.

## Current Task
- Goal: Implement Listing-page pre-search empty state from Figma node `23:1467`.
- Scope in: empty-state-only UI for `!lastSearch` (copy, plush artwork, squiggles, spacing), desktop + mobile responsiveness.
- Scope out: zero-results state, alert logic, worker/API behavior.
- Plan:
  - [x] Fetch Figma node context + screenshot and extract exact sizing/positions.
  - [x] Add local artwork/squiggle assets under `apps/web/public/empty-state`.
  - [x] Implement `!lastSearch` empty-state markup + CSS in listings view.
  - [x] Validate in Chrome MCP and run `cd apps/web && npm run build`.

## Current Task
- Goal: Share `normalizeForMatch` between web and worker without a behavior change.
- Scope in: move the function into `shared/normalize-for-match.js`, import it from both apps, drop it from worker `__testables`, retarget its unit test.
- Scope out: notification payload code and other worker matching helpers.
- Plan:
  - [x] Add the shared module and switch imports.
  - [x] Point the existing diacritic/punctuation test at the shared export.
  - [x] Run worker tests, web unit tests, web build, wrangler dry-run, and smoke tests.
- Evidence:
  - Tests/checks run: worker `test:all` 31 passed and `test:notifications` 27 passed; web `test:unit` 4 passed; web `vite build` succeeded; `wrangler deploy --dry-run` bundled the shared function; smoke 3 passed and notification smoke 2 passed.
  - Behavior validation: keyword matching still uses the same NFKD + diacritic strip implementation. Web unit test still shows TRÅDFRI for the keyword tradfri. Both bundles contain the shared normalizer.
- Review Notes:
  - Risks: bundlers fail to resolve a path outside each app directory.
  - Rollback: restore the local function and the web `__testables` import.

## Current Task
- Goal: Update empty-state node `23:1467` to latest Figma revision with centered content and refreshed assets.
- Scope in: center empty-state content on both axes, add search icon row, refresh changed artwork/squiggle assets.
- Scope out: search results states, alerts flow, worker/API logic.
- Plan:
  - [x] Pull latest Figma context/screenshot for node `23:1467`.
  - [x] Replace local empty-state assets with the updated Figma exports.
  - [x] Update JSX/CSS to match centered composition and new artwork details.
  - [x] Validate in Chrome MCP and run `cd apps/web && npm run build`.

## Current Task
- Goal: Open the item a push notification is about when the user taps it.
- Scope in: notification `url` for one listing vs several matches; `notificationclick` focuses an open app window or opens the target.
- Scope out: moving `normalizeForMatch`, alert matching, badge UX.
- Plan:
  - [x] One fresh offer: payload url is the IKEA as-is listing. Several: existing alert deep link.
  - [x] Click handler closes the notification, focuses and navigates an open app window, otherwise `clients.openWindow`.
  - [x] Worker payload test, service-worker click test, then worker, web unit, build, and smoke checks.

## Current Task
- Goal: Point the Pages production build at the worker and show search failures on Listings.
- Scope in: `VITE_API_BASE` on the Pages build, listings error for failed or non-JSON `/api/items`, confirm worker CORS and that alert/push calls share `API_BASE`.
- Scope out: worker API behavior, CORS policy changes (`Access-Control-Allow-Origin: *` already covers Pages and preview origins).
- Plan:
  - [x] Confirm live Pages `/api/items` returns HTML and the worker allows the Pages origin.
  - [x] Set `VITE_API_BASE` in `.github/workflows/pages-deploy.yml`.
  - [x] Show a listings error when search fails or returns non-JSON.
  - [x] Run worker tests, web unit and smoke tests, actionlint, and a preview search against the worker.
- Evidence:
  - Tests/checks run: worker `npm run test:all` 33 passed; web unit 7 passed; smoke 3 passed; notification smoke 2 passed; actionlint 1.7.7 on `pages-deploy.yml` exited 0.
  - Behavior validation: Pages `/api/items` is `text/html` index.html. Worker `GET /api/items` and OPTIONS from the Pages origin return `access-control-allow-origin: *`. Production bundle inlines the worker origin. Preview search for `billy` in Wrocław returned 2 BILLY items from the worker. HTML responses show "Search returned a non-JSON response." Text/plain JSON still renders listings.

- Review Notes:
  - Risks: a wrong `VITE_API_BASE` would send production traffic to the wrong host. The value is the existing public worker URL.
  - Rollback: revert the workflow env and the listings error UI. The previous deploy keeps calling same-origin `/api`.

## Current Task
- Goal: When an alert is created, record its current matches as already seen so only later offers count as new or trigger a push.
- Scope in: client snapshot on create, worker `seenIdsByAlert` for a newly synced alert id, one regression test per side.
- Scope out: startup check behavior beyond keeping a seed written during an in-flight check, settings, secrets, deploy config.
- Plan:
  - [x] Confirm the client snapshot is empty after create, and the worker's first cron counts every current match as fresh.
  - [x] Seed the existing snapshot and `seenIdsByAlert` at creation.
  - [x] Regression tests: N existing matches produce 0 new, and one later offer produces 1 new or 1 push.
- Evidence:
  - Tests/checks run: worker `npm run test:all` 34 passed and `npm run test:notifications` 30 passed. Web `npm run test:unit` 8 passed, `npm run test:smoke` 3 passed, `npm run test:smoke:notifications` 2 passed.
  - Behavior validation: before the fix, creating a billy alert for Wrocław (store 294) and reloading showed `New items (2)` with an empty snapshot. After the fix, the same steps left unread at 0 and showed no badge. The snapshot held the two current offer ids.
- Review Notes:
  - Risks: a failed fetch at create time leaves the baseline unset, so the next open or cron can still count current matches as new. Syncing an alert id that is already stored does not refresh its seen ids.
  - Rollback: revert the seed-on-create commit. Existing snapshots and `seenIdsByAlert` entries stay as they are.

## Current Task
- Goal: Design-system foundation for the web app (tokens only, no new dependencies).
- Scope in: `apps/web` CSS tokens, migrate existing CSS onto them, dev-only `/?ds=1` gallery, CI token check, copy/yellow/caps fixes from the design direction.
- Scope out: home redesign, worker, settings secrets, deploy config. Live search is already fixed. Max price stays removed.
- Plan:
  - [x] Add `tokens.css` from the mockup scale, aligned to current colors and shadows.
  - [x] Move styles onto those tokens. Yellow only on the primary CTA. No uppercase. Minimum 12px text.
  - [x] Dev-only token gallery and a CI check that raw colors, px font-sizes, raw shadows, and uppercase fail.
  - [x] Run unit, smoke, notification smoke, and the token check. Record gzip size and 390px screenshots.
- Constraints: visual refactor. Keep the plush empty state. Do not merge.
- Evidence:
  - `npm run check:tokens` passed, and a temporary `#ff00aa` in styles.css made it fail.
  - Web unit 9 passed. Smoke 3 passed. Notification smoke 2 passed.
  - `vite build` gzip: JS 68.94 kB → 68.93 kB, CSS 4.02 kB → 4.44 kB. Production bundle does not contain the design-system view.
  - 390×844 screenshots against the live worker: billy in Wrocław (store 294) still returns 2 items. Save alert stays `#ffdb00`. Search is black, nav active is `#e6f0f9` / `#0058a3`, Delete is `#d62728` text, Cancel is plain text.
- Review Notes:
  - Risks: caption text that was 8–10px is now 12px, so store-id chips are slightly larger. Slate grays collapse to `#5b5b5b`.
  - Rollback: revert this commit. No worker, secret, or deploy change.

## Current Task
- Goal: Auto-deploy the worker on push to `main` for worker-related paths.
- Scope in: `push` path filter and a non-cancelling concurrency group on `.github/workflows/worker-deploy.yml`.
- Scope out: changing `npm ci`, `npm run test:all`, secret put, or `npm run deploy`.
- Plan:
  - [x] Add the `push` trigger and `concurrency` group.
  - [x] Parse the workflow YAML and run actionlint.
  - [x] Open a PR against `main` and leave it unmerged.
- Evidence:
  - actionlint v1.7.12 on `.github/workflows/worker-deploy.yml` exited 0 with no findings.
  - PyYAML load confirmed `push` on `main` with the five path filters, `workflow_dispatch`, concurrency group `worker-deploy`, and `cancel-in-progress: false`. Existing steps remain `npm ci`, `npm run test:all`, secret put, and `npm run deploy`.
- Review Notes:
  - Risks: a push that touches a listed path deploys production. Queued runs still deploy in order because in-progress runs are not cancelled.
  - Rollback: revert this workflow change. Manual `workflow_dispatch` remains available.

## Current Task
- Goal: Serve the VAPID public key from the worker so live push subscribe works without a Pages build secret.
- Scope in: `publicKey` on `GET /api/meta`; web uses `VITE_VAPID_PUBLIC_KEY` when set, otherwise that field before subscribing.
- Scope out: workflow changes, secret changes, and any exposure of `VAPID_PRIVATE_KEY`.
- Plan:
  - [x] Add `publicKey` to the existing meta response.
  - [x] Resolve the key in the web subscribe path and error only when both sources are missing.
  - [x] Cover the worker response and the web fallback, then run worker, unit, and smoke tests.
- Evidence:
  - Tests/checks run: worker `npm run test:all` 34 passed; web `npm run test:unit` 9 passed; smoke 3 passed; notification smoke 2 passed.
  - Behavior validation: `GET /api/meta` returns `versionId` and `publicKey` and the body does not contain the private key. With no build variable, subscribe uses the worker key. With neither source, the settings status explains that push alerts are unavailable.
- Review Notes:
  - Risks: subscribe on the live site starts working only after this worker and the Pages build are both deployed. Until the worker deploy, `/api/meta` has no `publicKey`, so the new web code reports that the key is missing.
  - Rollback: revert the meta field and the web fallback. A build that still sets `VITE_VAPID_PUBLIC_KEY` keeps using that value.

## Current Task
- Goal: A create-alert button and sheet on the Alerts tab, plus Button and Sheet as the first design-system components.
- Scope in: `@base-ui/react` Dialog, token-only Button and Sheet, Alerts header and empty state, shared save path with the listings one-tap save, highlight, unit tests, dev `/ds=1` specimens.
- Scope out: worker, settings, secrets, deploy config, condition filter, max price, store chips, live match count, toast.
- Plan:
  - [x] Measure production JS gzip, add `@base-ui/react` (React 18, date-fns optional), stop if the delta exceeds 25 KB gzip.
  - [x] Add Button and Sheet and show them on `/ds=1`.
  - [x] Alerts header, empty state, sheet, shared seeded save, highlight.
  - [x] Behavior tests, unit, smoke, notification smoke, `check:tokens`.
  - [x] Screenshots at 390 and 1280 against the live worker.
- Evidence:
  - `vite build` JS gzip 56.59 KB to 78.05 KB (+21.46 KB) with `VITE_APP_VERSION=bundle-measure`. No `date-fns` in the lockfile. React 18.3.1.
  - Web unit 13 passed. Smoke 3 passed. Notification smoke 2 passed. `check:tokens` passed. Worker not changed, so worker tests were not run locally.
  - Live save of `kallax` wrote a snapshot id from the worker (`117614922426709940`). Highlight at 409 ms was `rgb(237, 244, 251)`.
- Review Notes:
  - Risks: the sheet adds about 21 KB gzip. The highlight uses `linear` because `--ease` finishes the fade in the first fraction of 1.5s.
  - Rollback: revert this commit. No worker, secret, or deploy change.

## Current Task
- Goal: One shared page container so Alerts, Listings, and Settings are inset from the screen edge and the page background reaches the bottom of the viewport.
- Scope in: `.page` padding and background, remove the mobile body background that stopped short, Base UI import check and gzip measurement.
- Scope out: notification-permission copy and behavior, keyword display, worker, settings logic, secrets, deploy config, plush artwork.
- Plan:
  - [x] Reproduce the 390px flush edge and the grey band under the white sheet.
  - [x] Add `.page` and use it for Alerts, Listings, and Settings. Keep the nav safe-area padding.
  - [x] Confirm Base UI imports are subpaths and measure gzip per primitive.
  - [x] Unit tests, `check:tokens`, e2e, before/after screenshots.
- Evidence:
  - At 390px, Alerts title, count, cards, and the permission line move from x=0 to x=16. Page background is white and 844px tall, so the grey band is gone. Settings title and section headings move to x=16. Listings hero stays full-bleed because its own padding already insets the search.
  - `npm run test:unit` 15 passed. `npm run check:tokens` passed. `npm run test:e2e` 3 passed.
  - Vite gzip (`VITE_APP_VERSION=bundle-measure`): Dialog subpath 78.06 KB JS. Same Sheet without the Dialog import 57.31 KB. Dialog cost +20.75 KB gzip. Root import 77.97 KB. Not shipped: `@base-ui/react/button` on top of Dialog is +0.08 KB.
- Review Notes:
  - Risks: desktop horizontal padding goes from 20px to 16px (`--space-4`). On small screens the listings shell cancels that padding so the search field does not get a second inset.
  - Rollback: revert this commit. No worker, secret, or deploy change.

## Current Task
- Goal: Notification notice, Settings controls, and keyword display on the web app.
- Scope in: NotificationNotice, Base UI Switch / ToggleGroup / Collapsible, Settings rhythm, keyword capitalisation on alert cards, design-system page, unit tests, screenshots, bundle delta.
- Scope out: worker logic, secrets, deploy config, i18n framework.
- Workflow: `docs/ai-debug-framework.md` (multi-file UI) and `docs/release-checklist.md` (web checks; no deploy). Branch `cursor/notification-notice-settings-3010`.
- Plan:
  - [x] Measure JS gzip and capture 390px before screenshots.
  - [x] Add the notice, Switch, store ToggleGroup, Advanced Collapsible, and keyword display.
  - [x] Add the same controls to `/?ds=1`.
  - [x] Unit tests for notice states, keyword capitalisation, and debug-gated Test buttons.
  - [x] Run `check:tokens`, `test:unit`, and `test:e2e`. Capture after screenshots and the bundle delta.
- Evidence:
  - `npm run check:tokens` passed. `npm run test:unit` 28 passed. `npm run test:e2e` 3 passed.
  - JS gzip with `VITE_APP_VERSION=0.1.0`: 77,857 bytes to 86,993 bytes (+9,136). Vite reported 78.05 kB to 87.13 kB.
  - iOS Safari outside the installed app is covered by `readNotificationPermission` and a unit test.
- Review Notes:
  - Risks: Advanced replaces the old debug tools, so Run alert check and Debug subscription are no longer in Settings. The bundle grows by the Switch, Toggle, and Collapsible subpaths.
  - Rollback: revert this commit. No worker, secret, or deploy change.

## Current Task
- Goal: Replace the floating pill nav with an iOS-style bottom tab bar (Home, Search, Settings), move the alerts list into Settings, and keep the large title off the status bar.
- Scope in: tab bar, tokens, safe-area header, alerts section on Settings, tests, 390px screenshots.
- Scope out: save-search-as-alert, Home edit/delete, moving store selection, a real Home feed, worker changes, deploy.
- Workflow: `docs/ai-debug-framework.md` (multi-file UI) and `docs/release-checklist.md` (web unit, tokens, smoke; no deploy).
- Plan:
  - [x] Capture the pill nav at 390px and the baseline gzip build.
  - [x] Add the tab bar and remove the pill nav CSS.
  - [x] Move alerts management into Settings. Home is a large-title placeholder. Default route stays Search.
  - [x] Sticky page header with a solid background and safe-area top padding. Page padding clears the bar.
  - [x] Unit tests, `check:tokens`, smoke. After screenshots, including a scrolled header and a badge.
- Evidence:
  - `npm run test:unit` 30 passed. `npm run check:tokens` passed. `npm run test:smoke` 3 passed.
  - Vite gzip with `VITE_APP_VERSION=baseline`: JS 87.13 kB to 87.28 kB (+0.15 kB). CSS 5.10 kB to 5.38 kB (+0.28 kB).
  - At 390px the search footer ends at y=779 and the bar starts at y=795. Scrolled Settings keeps the header at y=0.
- Review Notes:
  - Risks: `?tab=alerts` opens Settings, where the list now lives. The unread dot is on Settings. `theme-color` is the surface white so it matches the header.
  - Rollback: revert this commit. No worker, secret, or deploy change.

## Current Task
- Goal: Use a ready iOS 26/27 liquid-glass tab bar instead of the flat blur bar.
- Scope in: `@zakisheriff/liquid-glass` `GlassNav`, keep Home / Search / Settings and the unread dot, clear the taller floating bar.
- Scope out: Home data, alerts redesign, worker, deploy.
- Workflow: `docs/ai-debug-framework.md` and `docs/release-checklist.md` (web unit, tokens, smoke).
- Plan:
  - [x] Swap the custom bar for `GlassNav` and reset app button styles so the glass shows.
  - [x] Keep the IKEA blue active tint and the Settings unread dot.
  - [x] Unit tests, `check:tokens`, smoke, 390px screenshots.
- Evidence:
  - `npm run test:unit` 30 passed. `npm run check:tokens` passed. `npm run test:smoke` 3 passed.
  - Glass fill is `rgba(255, 255, 255, 0.66)` with `blur(6px) saturate(1.9)`. Footer ends at y=720, bar starts at y=766.
  - Vite gzip (`VITE_APP_VERSION=baseline`): JS 87.28 kB to 104.17 kB (+16.89 kB). CSS 5.38 kB to 10.29 kB (+4.91 kB).
- Review Notes:
  - Risks: the refraction engine is most of the gzip increase. On Android Chrome the library vibrates for 8ms on press; iOS does not.
  - Rollback: revert this commit. No worker, secret, or deploy change.
