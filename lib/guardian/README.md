# Guardian

Deterministic, fail-closed outbound filter for W2. It is pure TypeScript: no network, database, LLM or Linq calls.

## API

```ts
checkOutbound(input, context)
redact(text, context?)
```

`checkOutbound` returns:

```ts
{
  verdict: 'allow' | 'block' | 'rewrite',
  ruleId: 'G1' | 'G2' | 'G3' | 'G4' | 'G5' | 'G6' | 'G7' | 'none',
  reason: string,
  safeText?: string
}
```

Input and context shapes follow the shared W0 types from `lib/types/`: input has game/chat ids, `chatKind`, recipient player ids, text, optional attachments and agent; context has `names`, `nicknames`, `handles` and snake-case `assignments` (`giver_id`/`receiver_id`). Optional wish snippets and game state can be supplied for stricter G5/G6 enforcement. When no game state is supplied the Guardian conservatively treats the game as pre-reveal. Empty `assignments` is treated as a pre-draw context; once a supplied state is `DRAWN` or later, assignments must be complete. Unknown recipients, malformed state or inconsistent context are blocked under G7.

## Rules

| Rule | Enforcement |
|---|---|
| G1 | In a group, both members of an assignment pair in one sentence are blocked. |
| G2 | In a DM, names other than the recipient and the recipient's own receiver are blocked or rewritten. |
| G3 | In a DM, the recipient's own giver is blocked or rewritten, including possessive reveal phrasing. |
| G4 | In a group, both members of a pair anywhere in the outbound text are blocked, even across sentences. |
| G5 | Exact wish snippets supplied in context may go only to that receiver or their giver; in groups they are blocked before reveal. |
| G6 | Before `REVEALED`, explicit reveal wording is allowed only from the `santa` agent. Effects are not restricted here. |
| G7 | Missing, inconsistent or unsafe context fails closed with `block`. |

Matching lowercases text, removes diacritics, treats punctuation as separation, matches display names and their parts, explicit nicknames, phone digits and conservative same-length misspellings (one substitution or adjacent transposition for names of four or more letters). Group leaks are always blocked. A DM name violation may return `rewrite` only if replacing every sensitive name with `your person` or `your Santa` re-passes the complete rule engine.

## Redaction

`redact()` returns log-safe text for `guardian_events`: known names become `[name]`, contacts become `[contact]`, wish snippets become `[wish]`, and output is truncated. It never includes full E.164 handles.
