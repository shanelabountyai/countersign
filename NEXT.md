# NEXT

Deployed behind a shared password at https://countersign.labintelligence.co (D-78 to D-87). `main` clean, no open PRs.
Exec brief: https://claude.ai/artifact/9SoeELLhUFENLMwiSqNyer. Past handoffs are in git history (`git log -p NEXT.md`)
and the decisions log.

## 2026-12-06: technical write-up

`docs/WRITEUP.md` on branch `docs/writeup-2026-12-06`, draft PR for Shane (D-94 to D-97). Docs only. To do once it is merged:
paste https://github.com/shanelabountyai/countersign/blob/main/docs/WRITEUP.md into the build log's write-up field and the
brief link into its CMO field.

## Open, all time-gated

1. **Mon 2026-12-07: live check.** Walk `docs/DEMO.md` end to end on the live site. Demo proposals were sent/signed on
   Vercel by `npm run hosted:send-sign` (D-86); never re-render them on the laptop.
2. **After the live check: delete `.env.hosted`.** It holds the Neon owner string and the demo password.
3. **Around 12-08 or later: D-75 running-cost baseline.** `neonctl projects get <id> --org-id <org> --output json`
   (`compute_time_seconds`, `active_time_seconds`) and `vercel usage --from 2026-12-05 --to <today> --group-by project
   --json --scope <team>`. Record the numbers against D-75, then update the brief's running-cost bullet.
