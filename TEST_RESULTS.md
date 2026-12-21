# Pulse V2.5 verification record

21 December 2026. Node v24.24.0. No deployment, Git push, cloud account changes or paid service activation.

## Automated regression checks

- npm test: **37 passed, 0 failed, 0 skipped** (33 existing plus 4 new).
- npm run build: **passed** (TypeScript and Vite 6.4.6, 1,582 transformed modules).
- New provider summary tests: distinct operational and valid-feed counts, outages and maintenance, partial/missing/duplicate/unsupported and stale feed statuses.
- New D1 integration test: an existing GitHub independent probe is paused with history intact, all six official feeds continue, no independent probe is sent, and enabling an approved portfolio target yields a real scheduled report.
- Existing quota, redirect, SSRF validation, scheduler, incident, persistence, retention and visitor history tests pass.

## Browser smoke checks

Chromium/Playwright with deterministic mocked API responses (not actual website measurements).

- Default and old Overview routes, sidebar order, accessible GitHub link, all pages and Incident Sandbox navigation.
- Test your site has no Scheduled endpoints panel or coverage footnote even with an old independent monitor present in the snapshot.
- Popular Sites Uptime shows 5/6 operational, 1 degraded, 0 outages, 0 unknown, 6/6 valid in a controlled fixture. Opening the summary page added zero API requests; stale refresh produced 0/6 operational, 6 unknown and 0/6 valid.
- Manual analytics: one actual observation displayed directly, two observations plotted by check number, no daily/date uptime charts, local CSV export, print stylesheet and saved observations across reload.
- Portfolio Demo is available with no server report calls. When a live portfolio appears in the snapshot, its tab activates and loads only the portfolio report on demand. No generic scheduled analytics tab.
- Desktop and 320px mobile checked without horizontal page overflow or runtime JavaScript errors. Native Print / Save as PDF dialog was not separately exercised.

## Scope

No new dependencies, database migration, API Worker changes or deployment config changes. Six official provider feeds, shared outbound quota, normal snapshot polling and all scheduling safeguards remain unchanged. The independent target list is empty by default. Existing independent target records are retained under normal retention. Production quota enforcement and actual service health were not tested against Cloudflare.

See README.md for safe update-only ZIP extraction, local verification and monitor Worker/frontend redeployment instructions.
