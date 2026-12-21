# Pulse V2.6 verification record

21 December 2026 · Node v24.24.0. No production deployment, Git push or paid service activation.

## Automated regression

- `npm test`: **43 passed, 0 failed, 0 skipped** (37 prior tests + six new tests).
- `npm run build`: **passed** (TypeScript and Vite 6.4.6, 1,583 transformed modules).
- New assertion tests: exact expected HTTP status, inclusive 1,500 ms timing boundary, required JSON fields and allowed indicator values, malformed JSON, unavailable/oversized body, no response, non-2xx status, single request per feed, reported outage independent of assertion success, changed failure transitions and skip-aware recovery.
- New D1 integration test: existing provider payload retains latest reports, dashboard exposes the report without a new API route, repeated identical failures do not spam logs, recovered assertions emit a log event, no false outage and no additional scheduled requests.
- Existing scheduler quota, statement caps, incidents, retention, CORS, quick check safety, local Worker bundle, visitor analytics and provider summary tests pass.

## Browser smoke test

Chromium + Playwright, deterministic mocked dashboard data (not live website measurements).

- Test reports navigation, all six provider sections, passed/failed/skipped totals, filter and search, working JSON export.
- Stale and missing runs excluded from fresh totals. Stale overall snapshot resets fresh counts.
- Opening the report page sends zero additional API requests relative to the existing dashboard polling.
- Desktop and 320px mobile layouts tested; no horizontal document overflow or runtime JavaScript errors. Assertion details use stacked mobile rows.

## Limits and deployment

No migration, dependency, target configuration, schedule, API Worker or environment changes. Body assertions apply only to existing official JSON provider feeds; manual HEAD and independent portfolio probes are unchanged. Only latest results retained, with failure transition logs under existing retention. Production Worker CPU, D1 storage and free-plan quotas were not measured; check those after deploying the monitor Worker and frontend. No Cloudflare actions were performed.

See README.md for the upgrade commands.
