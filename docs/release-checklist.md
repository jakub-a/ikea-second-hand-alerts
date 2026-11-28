# Release Checklist

## Before deploy

1. Run worker tests:
   - `cd apps/worker && npm run test:all`
2. Run web unit tests:
   - `cd apps/web && npm run test:unit`
3. Run web smoke tests:
   - `cd apps/web && npm run test:smoke`
4. Run notification-focused worker tests:
   - `cd apps/worker && npm run test:notifications`
5. Run notification-focused smoke tests:
   - `cd apps/web && npm run test:smoke:notifications`
6. Run daily canary check locally (optional but recommended before notification changes):
   - `node scripts/canary-check.mjs`
7. Run reproducible search snapshot for changed search behavior:
   - `node scripts/repro-search.mjs --query "billy shelf" --stores "294,203"`
8. Verify one production sanity check manually:
   - single city search
   - multi city search
   - alert deep-link opens Alerts tab
   - per-alert unread counts remain isolated
9. Confirm latest canary workflow status:
   - GitHub Actions `Notification Canary` workflow is green or reviewed as non-blocking.

## Deploy

1. Worker:
   - `cd apps/worker && npm run deploy`
   - Or dispatch **Deploy Worker** (`.github/workflows/worker-deploy.yml`) from GitHub Actions, including the iOS app. It also runs on push to `main` when `apps/worker/**`, `shared/**`, root `package.json`, `package-lock.json`, or this workflow file changes. Steps: `npm ci`, `npm run test:all`, set worker secret `RUN_ALERTS_SECRET`, then `npm run deploy`. Runs share the `worker-deploy` concurrency group and do not cancel in progress. Manual dispatch is available after this file is on the default branch.
2. Web:
   - `cd apps/web && npm run build`
   - `cd apps/web && npx wrangler pages deploy dist --project-name ikea-second-hand-alerts-web`

## After deploy

1. Confirm Worker URL responds:
   - `GET /api/meta`
2. Confirm Pages URL serves latest assets.
3. Record deploy notes in PR:
   - hypothesis
   - evidence
   - fix summary
   - residual risks
