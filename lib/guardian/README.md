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
  ruleId: 'G1' | 'G2' | 'G3' | 'G4' | 'G5' | 'G6' | 'G7' | null,
  reason: string,
  safeText?: string
}
```

Input shape follows CONTRACTS.md section 4: game/chat ids, `chatKind`, recipient player ids, text, optional attachments and agent. Context contains the game's players (display names, nicknames, handles), assignments, optional wish snippets and optional game state. Empty `assignments` is valid only with an explicit pre-draw state (`DRAFT`, `OPEN`, `POLLING` or `LOCKED`); once the state is `DRAWN` or later, assignments must be complete. Missing game state, unknown recipients or inconsistent context are blocked under G7.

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
