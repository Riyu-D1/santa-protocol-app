# Quality harness

The quality harness is bound to the production path, not a parallel reference implementation: `FakeDatabaseClient` -> `PostgresConversationStore` -> the real conversation engine -> real webhook/job/outbox processing -> the fake messaging provider. Wall-clock time is compressed in scenario helpers, but command parsing, lifecycle transitions, Guardian checks, idempotency keys and durable-job semantics are production code.

## Suites

| Suite | Files | What it proves |
| --- | --- | --- |
| B1 regression | `tests/regression/b1-late-joiners.test.ts` | late joiners remain full participants; a draw includes every active named player exactly once; post-draw joins are refused |
| B2 regression | `tests/regression/b2-stray-games.test.ts` | bare JOIN/unknown text/empty Android-style bodies do not create stray games; unknown/finished codes have no side effects; STOP is global suppression |
| B3 regression | `tests/regression/b3-free-text.test.ts` | draw aliases work for hosts, are refused for guests, and do not misfire on negative or unrelated text |
| Webhook concurrency | `tests/concurrency/duplicate-webhook.test.ts`, `tests/concurrency/parallel-webhooks.test.ts` | duplicate and parallel webhook deliveries are deduped and produce one consistent game state |
| Outbox concurrency | `tests/concurrency/outbox-idempotency.test.ts` | parallel flushers do not send the same idempotency key twice; retry caps and dedupe hold |
| Matchmaker properties | `tests/properties/matchmaker.property.test.ts` | fast-check properties over the real matchmaker: no self-draw, bijection, exclusions, determinism and impossible-set rejection |
| Migration smoke | `tests/migration/smoke.test.ts` | every migration applies in filename order to a fresh scratch Postgres database; skipped loudly when no scratch database is configured |
| Provider replay | `lib/messaging/recorded-flow.test.ts` | the same complete game replays through real Twilio and Linq signature/normalisation paths using committed synthetic fixtures, with outbound HTTP mocked and no network |
| Rehearsal | `scripts/rehearse.ts` -> `docs/REHEARSAL.md` | deterministic complete six-player game with STOP, late-join refusal, exclusions, inferred currency, post-draw wishlist forwarding and FINISHED |
| Public e2e | `tests/e2e/*.spec.ts` | real Next.js application boots; public pages, compliance disclosure, security headers, token gates, privacy scan, 404 hygiene and Elf Workshop render correctly |

`tests/e2e/integration-gate.ts` has an empty `KNOWN_GAPS` set: public-surface assertions are hard, not provisional.

## Commands

```sh
pnpm test:quality   # regression + concurrency + properties + migration smoke
pnpm rehearse       # deterministic production-path game rehearsal
pnpm test:e2e       # Playwright against the real built application
pnpm verify         # lint, typecheck, unit, build, e2e, rehearsal
```

## Scratch Postgres

Migration smoke uses `QUALITY_TEST_DATABASE_URL` when present. It creates a fresh throwaway database, mirrors the Supabase roles required by the migrations, applies files in filename order and drops the database afterwards. It never uses production credentials.

## Provider fixtures

Twilio `.form` and Linq `.json` fixtures under `lib/messaging/fixtures/flow/` are synthetic. They use fake `+1555`/`+447700900` numbers and committed test secrets, never real credentials. Replay tests prove the engine consumes only normalised provider events and never imports adapter modules directly; the ESLint boundary supplies the static check.

## E2E output

Playwright screenshots and results are written under `tests/e2e/.output/`, which is gitignored. Final PR evidence describes the screenshots rather than committing generated artifacts.
