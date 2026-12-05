# DEPLOY — Countersign on Vercel + Neon

**Deployed behind a shared password, 2026-12-05** (D-86, D-87). Below is the order of work as written, with the seed
corrected by D-86. This is the order of work for Shane to put Countersign on a public address for the live gate on
Mon 2026-12-07. It was written on 2026-12-04 by a laptop session that prepared code and config only. That session
created no project, database, domain, DNS record or variable. Every step that touches Vercel, Neon or Cloudflare is
yours and is marked **You:**. The decisions behind it are D-78 to D-84 in `docs/countersign/DECISIONS.md`, and the
model is Truckroll's `docs/DEPLOY.md` (its PRs #12 and #13).

These stay true once it is deployed: the data is synthetic (Acme Studio and Globex Labs, `*.demo.test` accounts),
signing is mocked (no e-sign provider, D-01), and no email goes out (D-81). Until step 9's checks pass, the status is
"not deployed". After they pass, it is "deployed behind a shared password".

## The shape

| Piece | Where | What it runs |
|---|---|---|
| The app | Vercel project **countersign** (repo root, Next.js) | Pages, server actions, PDF rendering, `/sign`, `/verify`, `/api/cron`. Every page sits behind one shared password (D-80). |
| The database | Neon project **countersign**, Postgres 17 | Everything the app stores. |
| The address | **countersign.labintelligence.co** (Cloudflare, DNS-only) | `APP_URL`, so the origin of every signing link (D-79). |

You need no new account. Check your plans in "Needs Shane" at the end.

## Variables

These are names only. A value never goes in this repository, a chat or CI. Set each one for **Production** only.
Vercel sets `VERCEL` and `VERCEL_ENV` itself.

| Name | Value | Where it comes from | Without it |
|---|---|---|---|
| `DATABASE_URL` | `<Neon owner role, pooled>` | Neon → Connect → the owner role, **pooled** (the host has `-pooler`). RLS stays off (D-81), so the app connects as the owner. | The app refuses to start (`Invalid environment: DATABASE_URL`). |
| `AUTH_SECRET` | `<generate: openssl rand -hex 32>` | You. Put the **same value** in `.env.hosted` (step 5), because the seed seals the demo owners' and admins' TOTP secrets with it. If you change it later, re-run `npm run seed:hosted`. | Refuses to start. |
| `APP_URL` | `https://countersign.labintelligence.co` | D-79. Origin only, no trailing slash. Every `/sign/<token>` link the sender copies starts with it. | Refuses to start. |
| `EMAIL_ENABLED` | `0` | Literal (D-81). On Vercel Production the app refuses to start unless email is configured or turned off. | Refuses to start (`RESEND_API_KEY, EMAIL_FROM`). |
| `SMS_ENABLED` | `0` | Literal. A guard: nothing in Countersign sends SMS. | Nothing changes today. |
| `DEMO_MODE` | `1` | Literal. Turns on `/demo`, which is the only sign-in while email is off. | `/demo` answers 404. |
| `DEMO_ACCESS_PASSWORD` | `<you choose; 16+ characters suggested>` | You. Give it to the people you demo to. A change needs a redeploy. | Every page answers 503, because the gate fails closed on Vercel. |
| `CRON_SECRET` | `<generate: openssl rand -hex 16>` | You. Vercel Cron sends it to `/api/cron` as a bearer token. | `/api/cron` answers 401, so lapsed links are not marked expired (they still answer 410 at once, D-36). |

The app reads these too, but **do not set them**:

| Names | Why not |
|---|---|
| `DIRECT_URL` | Only migrations use it, and they run from your laptop. |
| `DATABASE_URL_SYSTEM`, `RLS_MODE` | RLS is off (D-81). |
| `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_SANDBOX_TO` | Email is off (D-81). |
| `TWILIO_*`, `SMS_SANDBOX_TO` | No SMS. |
| `AI_ENABLED` | Countersign makes no model calls. |
| `STRIPE_*` | Billing was removed (D-0B). |
| `SSO_*` | SSO is off. |
| `ALLOW_CLOUD_DB` | Only for your laptop's `.env.hosted`. On Vercel, `VERCEL_ENV` already lets the cloud database through. |
| `WEBHOOK_ALLOW_PRIVATE` | Refused in production. |
| `NODE_ENV` | Not needed. |

## Steps, in order

1. **You: merge the PR** "Countersign: deploy prep for the live gate (no deploy)" once its CI is green. No Vercel
   project is linked yet, so merging starts CI and nothing else.
2. **You: create the database (Neon).** Create a new project `countersign` on Postgres 17, with the default database
   and owner role. Pick the region closest to your Vercel functions; Vercel's default is Washington, D.C. (`iad1`).
   Copy two connection strings for the owner role: **pooled** for the app's `DATABASE_URL`, and **direct** for
   `.env.hosted`.
   - **Check once, in Neon's SQL editor:** `SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user;` must
     answer `t`. The migrations turn RLS policies on and force them, and with `RLS_MODE` unset the app relies on the
     owner bypassing them. If it answers `f`, stop, because the app would see no org rows.
3. **You: create the app project (Vercel).** Go to Add New → Project and import `shanelabountyai/countersign`. Set
   framework Next.js, Root Directory the repo root, and production branch `main`. Leave the build command as it is
   and name the project `countersign`.
   - The import starts a first build. With no variables set, it either fails or builds pages that answer errors
     (503 from the gate). Both are expected.
   - Under Settings → Environment Variables, leave "Automatically expose System Environment Variables" on. The gate
     fails closed only when it can see `VERCEL` at runtime.
4. **You: the domain.**
   1. In Vercel → `countersign` → Settings → Domains, add `countersign.labintelligence.co`.
   2. In Cloudflare, add the record Vercel shows. The other projects use an A record set to **DNS only** (grey
      cloud).
   3. Wait for Vercel to show the domain as valid, with its certificate issued.
5. **You: migrate and seed from your laptop.** You do this once; there is no nightly reset (D-84). Re-running
   `seed:hosted` is safe: it adds a seeded proposal only if its title is missing.
   In this folder, on `main` after the merge, with `npm ci` done, create `.env.hosted`. It is gitignored by `.env.*`;
   check with `git check-ignore .env.hosted`.

   ```
   DATABASE_URL=<Neon owner role, direct (no -pooler)>
   DIRECT_URL=<the same direct string>
   ALLOW_CLOUD_DB=1
   AUTH_SECRET=<the same value as the Vercel project's>
   APP_URL=https://countersign.labintelligence.co
   ```

   Then run:

   ```bash
   npm run db:migrate:hosted   # prisma migrate deploy: 31 migrations on a new database
   npm run seed:hosted         # seed-demo (Acme Studio, Globex Labs, six accounts), then the two proposals as drafts (D-86)
   ```

   **Then, after step 7s deploy:** `npm run hosted:send-sign` (needs `DEMO_ACCESS_PASSWORD` in `.env.hosted`) sends both
   drafts and signs the first **on the deployed app**, then checks both signed documents on `/verify`. A laptop render does
   not re-derive on Vercel (D-85, measured 2026-12-05), so the seed never renders a PDF itself (D-86). The paragraph below
   is the original D-84 plan, kept for history.

   `seed:hosted` prints the six accounts, then Acme's two proposals: **"Website refresh and online booking"**, signed
   by the fictional client with one add-on, and **"Quarterly SEO retainer"**, sent and waiting. Both go through the
   app's real send and sign path, so their PDFs, certificate and audit trail are what the app would store. They are
   rendered on your laptop, not on Vercel; step 8.6 is the Vercel render check. `ALLOW_CLOUD_DB=1` is the cloud-database guard's escape hatch (INV-18);
   keep it out of `.env.local`. Delete `.env.hosted` afterwards if you like, since it holds the owner's connection
   string.
6. **You: set the variables** from the table above, Production only.
7. **You: deploy.** Go to Deployments, open the latest and choose Redeploy. The ignore step builds a Redeploy of the
   same commit, skips every Preview, and skips docs-only commits (D-82). The build is `next build` and does not
   touch the database.
8. **You: smoke checks**, in this order. `$APP` is `https://countersign.labintelligence.co`.
   1. **Gate:** `curl -I $APP/` → 401 with `WWW-Authenticate: Basic`. Then open a private window, enter any username
      and the password, and you should reach the home page. `curl -I $APP/sign/x` and `curl -I $APP/verify` → 401
      too (D-80).
   2. **Health:** `$APP/api/health` with the password → `{"ok":true}`. This proves the app reaches Neon.
   3. **Cron:** `curl -H "Authorization: Bearer <CRON_SECRET>" $APP/api/cron` → JSON with a `countersignExpire`
      field. The same call without the header → 401.
   4. **Demo sign-in:** `/demo` lists the six accounts. Sign in as `owner@acme.demo.test`, then open Acme Studio: the
      home lists the two seeded proposals, one signed and one sent. Open the signed one, download its PDF and
      certificate, and upload each on `$APP/verify` → "Verified" (the laptop-rendered record checked by the deployed
      re-render). Nothing has compared a laptop render with a Vercel render yet, so if this says "Not verified",
      run 8.5 and 8.6 first. **If 8.6 verifies but the seeded PDF does not**, the two platforms render differently:
      the seed must not be shown. A signed version cannot be deleted (the database freezes it), so reset the
      database: `npx dotenv -e .env.hosted -- prisma migrate reset --force` (or delete and recreate the database in
      Neon), then `npm run db:migrate:hosted` and `npx dotenv -e .env.hosted -- tsx scripts/seed-demo.ts` (accounts
      only, no proposals). Then sign one proposal on the live site through 8.5 and 8.6: that becomes the demo's signed
      proposal (D-85). **If 8.6 fails too**, the problem is the deployed renderer, not the seed: stop and read the
      runtime log.
   5. **PDF on Vercel:** Templates → "Add the sample template" → new proposal → Send. A copyable link starting
      with `https://countersign.labintelligence.co/sign/` means Vercel rendered and hashed a PDF. **No run has
      checked this yet:** if Send fails, read the runtime log first, since PDF rendering (`@react-pdf/renderer`,
      built-in fonts) is the one server dependency nothing has exercised on Vercel.
   6. **Sign and verify:** open the link in a second private window, sign it with a typed name and the consent box,
      then download the signed PDF and the certificate. Open `$APP/verify` and upload each one → "Verified". This
      check is the one that matters most: `/verify` re-renders the document on Vercel and compares bytes, so
      "Verified" proves the deployed render matches the recorded one (D-40, D-45).
   7. **Walk-through:** walk `docs/DEMO.md` stops 1–16 once, top to bottom, on the deployed address. Stop 17
      (expiry) takes days, and step 8.3 covers its cron half.
9. **You: flip "not deployed"** only after step 8 passes. Never write the password in the repository.

   | File | Change |
   |---|---|
   | `README.md` | Add the address and "behind a shared password". |
   | `docs/DEMO.md` line 3 | Say "deployed behind a shared password". Keep the local "Start it" section. |
   | `docs/RELEASE_NOTES.md` | Add a new "Deployed — 2026-12-0x" entry. Leave the 11-24 entry, which is history. |
   | `docs/LINKEDIN_DRAFTS.md` | Lines 6, 19 and 44 say "not deployed". Edit them before posting. |
   | D-75 | Running cost: add the first measured figure (see the cost review below). |
   | Exec brief | "Countersign in Brief" (https://claude.ai/artifact/9SoeELLhUFENLMwiSqNyer): the deploy line. |

## Live gate checklist (Mon 2026-12-07)

| Gate item | How to verify it | Covered by |
|---|---|---|
| **Public URL** | Step 8.1 from a phone on cellular: 401 without the password, the home page with it. | D-79, D-80 |
| **Seeded demo path** | Step 8.4: `/demo` lists six accounts; Acme Studio's home shows the seeded signed and sent proposals, and the signed one verifies on `/verify` (D-84). | `e2e/demo.spec.ts`, `tests/integration/countersign-seed-proposals.test.ts` (local) |
| **One clean end-to-end flow** | Steps 8.5 and 8.6: template → proposal → send → client signs → certificate → `/verify` "Verified" on the deployed address. | `e2e/signing.spec.ts`, `e2e/verify.spec.ts` (local); not yet on Vercel |
| **Design implemented** | Client review at 390 px with no sideways scroll (DEMO stop 16). Org brand on client pages (stop 15). | `e2e/design.spec.ts` (axe WCAG 2.1 AA, local) |
| **README / demo script** | The README points at `docs/DEMO.md` and this file, and carries the address after step 9. | This PR (no address yet) |
| **Your click-through** | DEMO.md stops 2 (recent proposals on the org home), 8 (the total announced) and 16 (sender pages at 390 px): the three that are only partly automated. Mark each one in DEMO.md. | Not yet clicked through by Shane |

## Rolling back

| Situation | What to do |
|---|---|
| A bad deploy | Vercel → Deployments → the last good one → Promote (Instant Rollback). |
| Database | This PR adds no migration, so there is nothing to undo. |
| Taking the demo down without deleting anything | Pause the Vercel project, or remove the domain. Unsetting `DEMO_ACCESS_PASSWORD` and redeploying also takes it down: on Vercel the gate then answers 503 to everyone. |
| Removing everything | Delete the Vercel project, the Neon project and the Cloudflare record. |

## Cost review (decide at deploy, per the closure rule)

| Item | Running | Default |
|---|---|---|
| Vercel builds | One per production push that changes code. Previews never build (D-82). | Keep |
| Vercel Cron `/api/cron` | Daily at 06:00 UTC. It marks lapsed links expired; the links already answer 410 on their own. | Keep daily |
| Neon compute | Autosuspends when idle; the daily cron wakes it once a day. | Keep, and measure `compute_time_seconds` a week after deploy |
| Email, SMS, AI, payments | None | Off |

Record a baseline in D-75 after the first week: `neonctl projects get <id> --output json` and
`vercel usage --group-by project`.

## What this session checked, and what it did not (2026-12-04, laptop)

**Checked here:**

- The gate's decision function on Vercel-like inputs: every page answers 401 without the password, `/sign/**` and
  `/verify` included; 503 when no password is set; `/api/cron` and `/api/v1/**` are exempt. Source:
  `tests/countersign/demo-access.test.ts`.
- The full local gate with `src/proxy.ts` in place (gate open off Vercel), recorded in the PR.
- `scripts/vercel-ignore.sh`, both outcomes, against real commits (D-82).
- `foundation:drift` clean against v1.7.0.

**Not checked:**

- Anything on Vercel, Neon or Cloudflare. That includes `proxy.ts` on Vercel's runtime, PDF rendering there, the
  ignore step run by Vercel, the cron firing, and `rolbypassrls`.

## Needs Shane

| Item | What to decide |
|---|---|
| **Plan check** | You need one Vercel project and one Neon project. Confirm your plans cover them, and that Hobby's once-a-day cron is enough (it is: D-36 only needs daily). |
| **The password** | Decide how a hiring manager gets `DEMO_ACCESS_PASSWORD`. It is never written in the repo. |
