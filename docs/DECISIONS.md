# Decisions

- Final user prompt dated 2026-12-12 supersedes the earlier public brief where they conflict. In particular, topic branches may be merged into `public-v1` by Devin, while `main` remains untouched and unmerged.
- The simplified `OPEN -> DRAWN -> FINISHED` lifecycle is authoritative. The old budget-poll/payment/reveal chain is experimental and off by default.
- Payments are not part of the default product because the operator should not hold participant money and the core game must complete on plain SMS.
- Real groups/polls are progressive enhancements only; fan-out direct texts are the canonical portable behaviour.
- The custom Postgres-backed job model is preferred over a long-running worker dependency because the deployment target is Vercel serverless plus Supabase. Cron remains a sweep backstop.
- Viewer tokens are random secrets shown only in private host messages and stored hashed.
- Existing child PRs #37-#40 are treated as implementation references; final integration must satisfy the stricter final prompt rather than preserving their older lifecycle assumptions.
