# Countersign — write-up

**Headline: a signing record that can be re-checked later, not just looked up.** The question a signing tool has to
answer months afterwards is "is this the document that was signed?" Countersign answers it by rebuilding the record
from stored data and comparing bytes, instead of trusting a stored hash (D-40).

Status on 2026-12-06: built in four phases and a design pass (PRs #1 to #4, #6, #10, #11), with template upgrades in
#7 to #9, deploy prep in #13 and an e2e seed fix in #14; deployed behind one shared demo password
at https://countersign.labintelligence.co since 2026-12-05 (D-78 to D-87). Synthetic data only: two made-up companies
and six demo accounts. Signing is mocked on purpose (D-01) and email is off (D-81). Nobody outside the project has used
it. Every number below comes from a file in this repository; none is a benchmark or a user result. Decision numbers
point at `docs/countersign/DECISIONS.md`.

Countersign is not a legally vetted e-signature product and not legal advice (README).

## At a glance

| | |
|---|---|
| **Who it is for** | A services business that sends quotes, and the client who signs them (PRD "Why"). Lab Intelligence is named as a possible first user. |
| **What it does** | Templates become priced proposals. A proposal is rendered to a PDF, sent as a one-time signing link, opened, then signed or declined by the client. The client gets a completion certificate, and anyone holding either PDF can check it on a public verify page. |
| **What was decided** | Mocked signing with a real audit trail (D-01). Money in integer cents (D-03), tax rounded once per rate (D-18, Shane's call). Sent and signed records frozen by database triggers (D-21, D-35). Add-ons recorded with the signature, so the signed PDF never changes (D-32). Verify re-derives the record (D-40). |
| **What was left out** | A real e-sign provider, payments and deposits, email to the client, and any legal review (PRD "Out of scope", Phase 4 plan, D-01, D-81). Mockup details with nothing behind them (D-56). Dark mode (D-51). |
| **The complete journey** | Draft from a template → send (copy the one-time link) → client opens it, which records the view → picks add-ons → signs or declines → both sides get the certificate → anyone verifies the PDF or certificate on `/verify`. |
| **Why someone would come back** | By design, not observed with users: the next quote starts from a saved template (D-20); links expire after 1 to 90 days and "New link" replaces one (D-36); a decline shows its reason to the sender (D-69); when a client or their lawyer asks "is this what was signed?", `/verify` answers (D-40). |
| **Design** | Built from Claude Design artboards: one shared stylesheet, system fonts, light only (D-49 to D-51). Every status is word, glyph and colour (DUX-02). Automated axe checks on every Countersign page (D-60). The client review page fits a 390 px phone (DUX-05). Each org sets its own logo and accent colour (D-66). |

## Architecture

### Stack

Countersign is a clone of my saas-foundation template (cloned at v1.6.2, now on v1.7.0): Next.js 16, Prisma 7 on
Postgres, Vitest with fast-check, Playwright. The template brings sign-in, orgs and roles, one authorization path, an
append-only audit log and cron, plus a rule that a clone never edits template-owned files. The billing module was
removed because nothing here is sold (D-0B). PDFs come from React-PDF rather than headless Chromium, because
deterministic bytes were easier to get that way, and the whole design depends on them (D-02).

Two template collisions came up: removing billing broke one of the template's own tests (D-05), and a React-PDF
dependency tripped an unanchored exclude in a template script until I anchored it and recorded the patch (D-39).

### Money

Prices are integer cents (D-03). Quantities are integer thousandths, so 1.5 hours is 1500, and rates and percent
discounts are integer basis points. Arithmetic runs in `BigInt` and results are checked to be safe integers (D-08).
Every rounding step is half up, which is what a client checking by hand expects (D-09). A proposal-level discount
lands before tax and is split across lines by largest remainder, with ties broken by line id, never by position
(D-10). That is what keeps totals independent of line order (invariant CS-01).

Tax is the decision I'd point a reviewer at. I first rounded tax per line (D-11). The review of PR #1 showed that
overstates tax by up to half a cent a line: ten lines of 5¢ at 10% came to 10¢ instead of 5¢. Shane chose to round once
per rate on the subtotal, and each rate's tax is allocated back to its lines for display, so line taxes still add up
exactly (D-18). Tax rates above 100% are refused (D-18). The editor reads amounts as exact decimal strings and refuses
extra decimals rather than rounding them, so no float touches money anywhere (D-23).

### Versions and the database freeze

A version moves draft → sent → viewed → signed, declined or expired. A client can sign or decline only after a recorded
view (D-12). Editing anything after send supersedes the version: v1 is frozen, v2 is a new draft, and v1's link starts
answering HTTP 410 (D-13, CS-03). Content lives on each version, copied from the template, so a template edit never
changes an existing proposal (D-20).

The freeze is in Postgres, not just in app code (D-21). Triggers allow a version that has left draft to change only its
status, and only along the allowed transitions. A signed version accepts no update at all, and its sections and lines
cannot be touched. Phase 3 extended this (D-35): stored documents and signatures are insert-only, a version cannot
enter `sent` without a stored PDF whose hash matches, and a signing link can only be revoked once. The designed escape hatch
is deleting the whole org, so the template's org-deletion cascade still works. Anything that was sent cannot be deleted
(D-28).

### Hashing, and verifying by re-derivation

The PDF is rendered once at send, its SHA-256 is stored with the version, and the bytes themselves are stored too
(D-31). Rendering is still deterministic: pinned React-PDF, built-in Helvetica, fixed metadata, creation date set to the
send time. The built-in fonts only cover WinAnsi (Latin-1 plus a few symbols), so send refuses content with other characters and names them, rather
than sending a PDF with missing glyphs (D-31).

The review of PR #1 found three hash bugs before any UI existed: two hex normalizers disagreed (D-15); a sign from a
stale v1 page would have signed v2, so client events now carry the version and hash the page showed (D-16); and a
superseded version's PDF, which keeps its hash, would have verified as signed (D-17).

The public `/verify` page (D-40) hashes the uploaded bytes, finds the stored document with that hash, and says
**Verified** only if all 8 checks pass. Among them: the version is signed, the trail has send, view and sign events with
this hash, the agreed price re-computes, and both the proposal PDF and the certificate re-render from stored data to the
identical bytes. A stored hash alone only proves the stored bytes match the stored hash. Re-rendering catches a record
edited at rest. The page is designed to be public because the people who need it, a client, their lawyer or an auditor, have no
account (in the deployed demo it sits behind the shared password, D-80). The lookup only answers someone who already holds the exact bytes (D-40).

Re-rendering made two things fragile, and issue #5 fixed both. A renderer upgrade could change the bytes, so the
renderer is pinned exactly. Each stored document records a fingerprint of the whole render stack, and a mismatch
explained only by a changed renderer gets its own verdict, "renderer changed", instead of a false tamper alarm (D-45).
Renaming an org broke re-rendering, because the name is printed on both PDFs; each document now snapshots the org name
it printed (D-46, superseding D-41).

### Signing links

The template's share links are not bound to a version and cannot answer 410, so Countersign has its own `SigningLink`
table that stores only a hash of the token (D-29), served by route handlers because an App Router page cannot set 410
(D-30).

The view is recorded on an explicit "Open proposal" POST, not on GET (D-33). Mail scanners and link previews fetch
links, and since a view is the precondition for signing, a GET would record views no person made. Links last 1 to 90
days, 30 by default. An expired link answers 410 at once, and a daily cron then marks the version expired (D-36). A sign
or decline posted from a stale page lands on a branded notice instead of a bare 410 (D-67).

### Consent and the audit trail

Client events go into the template's append-only audit log (D-34). Each carries the time, the version, the document
hash, the user agent, and the IP as a keyed HMAC. A plain hash of an IPv4 address can be reversed by trying every
address, so it isn't used (D-34). Signatures are typed or drawn, and an explicit consent checkbox is required. The consent
text is a versioned constant stored verbatim with the signature and printed on the certificate (D-37). The checkbox
shows a short label. The exact stored wording, which names the document hash, sits behind a disclosure, and Shane kept
that reading (D-54, D-66).

### Add-ons recorded with the signature

Proposals have optional extras the client can tick, and that collided with the freeze. One way out was a new version
and PDF for every tick. Instead, the sent PDF lists each add-on with its price, and the client's choice, with totals
re-computed by the same pricing function, is stored with the signature and printed on the certificate (D-32). The
document the client read is byte for byte the document they signed. The trade-off is one more place to look: the final
price is on the certificate, not the proposal.

## Testing and verification

**What the suites cover.** Pure modules got table tests and fast-check property tests first: pricing totals stable under
line reordering (CS-01), byte mutations failing verification (CS-02), and random event sequences writing exactly one
audit event per transition (CS-04) (Phase 1 and 2 plans). The freeze tests run raw SQL against sent, signed and
superseded rows and expect every write to raise (Phase 2 plan). The verify tests flip every byte of a real 5,930-byte
proposal PDF one at a time, plus one byte appended and one removed: 0 of those still verified (README, Phase 4 run).
Integration tests tamper with stored records at rest, such as a signature total, a frozen line or an audit row, and
expect "the stored record is inconsistent" (README).

**The recorded gate.** The last full local run, on 2026-11-24, was 812 unit, property, integration and invariant tests
passed and 31 skipped across 63 files, and 23 of 23 end-to-end tests in 12 files against a production build (D-73,
D-77). Tests were added after that run (D-80, D-84), so it is a dated snapshot. Cloud sandboxes could not download Prisma's engine,
so local runs used stand-ins, GitHub CI is the real gate, and CI diffs the hand-written migrations against the schema
(D-06, D-27, D-73).

**Accessibility.** `@axe-core/playwright` runs WCAG 2.1 A/AA checks on every Countersign page (D-60, DUX-01). Two
behaviours are not automated: focus moving to a refused sign's message, and the polite announcement of a changed total
(DUX-09, DUX-10).

**The demo script.** `docs/DEMO.md` has 17 stops, each tied to a named test that passed: 14 fully covered, 3 partly, and
none yet clicked through by Shane (D-74).

**The e2e seed race (D-88 to D-93).** Seven specs each re-seeded the demo data in their own setup. With more than one
Playwright worker on an empty database those seeds could run at once, and the org upsert is not atomic there. Run 7 times
at once in one process, 1 call succeeded and 6 failed on the unique slug (D-88). The fix is one global seed before any
spec. No spec reseeded on purpose (D-88). The race itself did not reproduce at the e2e level in a 2-CPU sandbox, so the
evidence is the in-process run (D-90).

Chasing it surfaced two older timing flakes. Next 16 streams metadata after the page body, so just after a navigation
the page has no `<title>` and axe flagged it; the helper now waits for the *expected* title (D-91, D-92). An add-on tick
could land before React hydrated; the test now retries it until the total changes (D-93). Neither fix removes a check.

## Deploy

Countersign runs on Vercel with a Neon Postgres database, at its own subdomain (D-78, D-79). Every page sits behind one
shared password, `/sign` and `/verify` included, because in the demo the presenter plays the signing client (D-80). That
gate is a demo convenience, not access control (D-80). Deploy prep also found that the demo sign-in would have been
reachable on a public address, so the gate was ported from Truckroll before anything went live (D-80). Email, SMS and
SSO are off (D-81). Preview builds are skipped and docs-only commits do not deploy; the ignore script's logic was checked by hand, and
Vercel running it is not verified (D-82).

**The render mismatch.** The first plan seeded accounts only (D-83). Shane reopened it so the demo would not open on an
empty org: seed one signed proposal and one waiting, through the app's real send and sign code (D-84). Those PDFs were
rendered on my laptop, and nothing had compared a laptop render with a Vercel render, so I wrote a fallback into the
deploy steps first (D-85).

It was needed. On 2026-12-05 the seeded PDF and certificate failed both re-render checks on Vercel's `/verify`, while a
proposal sent and signed on Vercel verified there. The same seeded records verified on the laptop under local time and
under UTC, on the same Node major. **Cause not identified** (D-86). The verdict was "the stored record is inconsistent",
not "renderer changed" (RELEASE_NOTES), so the recorded render-stack fingerprint matched the running one (D-45): the
difference lies somewhere the pinned package list does not capture.

The fix was to never render on the laptop for the hosted database. It was reset, the seed now stops at saved drafts,
and a Playwright script drives the live site to send both, sign the first, and confirm its PDF and certificate both verify
(D-86). Shane counted DEMO.md stops 1 to 16 as covered by the e2e suite; the Monday live gate is the hand
walk-through (D-87).

The part I like: the verify page did its job on my own seed data, refusing to call a record verified when the deployed
server could not rebuild it.

## What I'd do next, and known gaps

- **Walk the demo on the live site** at the Monday 2026-12-07 check. Nobody has clicked through it there yet (NEXT,
  D-87).
- **Measure running cost.** No build or running cost has been measured, so none is stated. The $1.00 a month AI cap per
  demo org is a limit, not a cost, and Countersign's own code makes no model calls (D-75).
- **Find the laptop-versus-Vercel render difference**, so a seed could be rendered anywhere (D-86).
- **Legacy documents.** Documents stored before the org-name snapshot fall back to the current name, so a rename still
  breaks their re-derivation (D-41, D-46).
- **Hand checks and small UX debt.** Three demo stops are partly automated (D-74). DUX-09 and DUX-10 are not automated.
  Some review findings were accepted but not fixed, such as inline text links under 44 px (D-65). A hydration marker is
  the upgrade if more specs hit the add-on timing (D-93).
- **Upstream fixes for the template**: the billing-removal test, the rsync exclude, the form reset and the e2e seed
  (D-05, D-39, D-62, D-88).
- **Out of scope on purpose**: a real e-sign provider, emailing proposals, payments, and a verify link or QR code inside
  the PDF, which would change the hashed bytes (D-01, PRD, Phase 4 plan).
