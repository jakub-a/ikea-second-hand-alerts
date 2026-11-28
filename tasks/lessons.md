# Lessons Log

Add entries only for repeated issue classes or high-impact misses.

## Entry Template
- Date:
- Pattern:
- Impact:
- Guardrail:
- Verification check:

## Entries

### Entry
- Date: 2026-02-20
- Pattern: Locale-sensitive keyword matching missed alert triggers (`Trådfri` vs `tradfri`).
- Impact: Users can miss notifications for expected products despite active alerts.
- Guardrail: Normalize both offer text and keywords (NFKD + remove diacritics + whitespace collapse + lowercase) before matching.
- Verification check: Worker unit tests for diacritic/case/punctuation scenarios + integration dry-run debug counters for matched/fresh/suppressed paths.

### Entry
- Date: 2026-11-28
- Pattern: Pages production build ran without `VITE_API_BASE`, so the web app called same-origin `/api/*` and received the SPA `index.html`.
- Impact: Live search did nothing, and Alerts showed `Worker unknown` plus a JSON parse error while the worker itself was healthy.
- Guardrail: Set `VITE_API_BASE` on the Pages build step. Surface failed or non-JSON search responses on Listings.
- Verification check: Built bundle contains the worker origin. Web unit test shows the listings alert for an HTML `/api/items` response.
