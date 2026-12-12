# Matchmaker

Pure Secret Santa draw logic for W2. No network, database, LLM or Linq calls.

## API

```ts
draw(players, exclusions?, seed?)
```

- `players`: 2-31 distinct player id strings.
- `exclusions`: symmetric pairs, accepted as `[a, b]`, `{playerA, playerB}` or `{player_a, player_b}`.
- `seed`: optional string. Supplying the same seed, players and exclusions always produces the same draw.

On success it returns:

```ts
{ pairs: [{ giver, receiver }], seed }
```

Every player appears exactly once as a giver and exactly once as a receiver, nobody draws themselves, and excluded pairs cannot draw each other in either direction. If no draw exists, it throws `NoValidDrawError` with `code === 'NO_VALID_DRAW'`.

## Method

The implementation first tries seeded random derangements. If retries do not find one, it uses a deterministic-in-seed, matching-guided fallback. The fallback checks perfect matchings in the remaining bipartite graph, so it is guaranteed to find a valid assignment whenever one exists for these small game sizes.
