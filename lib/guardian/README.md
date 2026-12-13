# Guardian

Deterministic, fail-closed outbound filter. It is pure TypeScript: no network, database, LLM or provider calls.

`checkOutbound(input, context)` returns `allow`, `block`, or `rewrite` with a fixed rule id and a category-only reason. It protects Secret Santa secrecy by blocking pair exposure in group text, forbidden recipient/giver names in direct messages, private wish details outside their allowed recipient path, and malformed or missing context. Inconsistent context fails closed.

The current canonical lifecycle is `OPEN -> DRAWN -> FINISHED`, plus `CANCELLED`. The guard remains conservative before and after the draw unless its supplied context explicitly represents a revealed state; product messages that must reveal an exact assignment are sent only as direct assignment messages.

`redact()` exists for legacy log-shaping tests, but operational persistence uses `lib/security/redaction.ts`, which stores only a content-free length marker rather than fragments of wishes, names, handles or AI descriptions.
