# Foundation patches (Countersign)

Template-owned files this clone changes, each excused by path and diff hash (`npm run foundation:drift`). Move each one
upstream and delete its line once the template carries it.

`scripts/foundation-check-modules.ts` `b8b7d79f07d6` — the scratch-copy rsync excluded `src/generated` unanchored, which also drops every dependency's `dist/src/generated` (yoga-layout, used by @react-pdf/renderer, D-31), so `next build` in the copy failed; anchored to `/src/generated` (D-39). Upstream F-row candidate.

`src/proxy.ts` `0b9b6343dbda` — Countersign D-80 (deploy prep, 2026-12-04): an added file, no template line changed, ported from Truckroll D-82 (same shape as Turnstile D-46). The path is on drift's owned list, but the template ships no `proxy.ts`; core's `src/core/demo-gate.ts` says the gate is "checked by the clone's proxy.ts". It calls core's `gate` through `admit` in clone-owned `src/lib/demo-access.ts` (exempt: `/api/cron`, `/api/v1/**`). Upstream with Truckroll's and Turnstile's: ship a template `proxy.ts` that reads exempt paths from a clone-owned file, or take `src/proxy.ts` off the owned list.
