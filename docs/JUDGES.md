# Santa Protocol: notes for judges

This file follows the README outline in `SUBMIT.md`. It describes the code on upstream `main` at the time of this branch. Anything that exists only on an unmerged branch is named as that branch. Anything with no implementation is marked **planned**.

No usage count is included. No person is listed as a user. No model id is written here, because the repo does not commit one. No live URL, JOIN number, or QR is written here, because none is recorded in the repo.

## 1. What it is

Santa Protocol is a multi-agent Secret Santa meant to run in iMessage through Linq.

**Live URL:** none recorded. `HANDOFF.md` says the production URL is pending. `NEXT_PUBLIC_APP_URL` is an empty name in `.env.example`.

**JOIN number and QR:** none recorded. `NEXT_PUBLIC_JOIN_NUMBER` is an empty name in `.env.example`. The home page on `main` is the scaffold placeholder in `app/page.tsx` ("Scaffold in progress"). It has no JOIN link and no QR code.

The JOIN landing page, including an `sms:` link and a QR code, is on fork branch `b/w5-landing` and is not merged. The public live board is on fork branch `b/w5-live` and is not merged.

`GET /api/health` is on `main` and returns a JSON body with `ok: true`. It does not require a login.

## 2. Thirty-second try-it

These steps use only what `main` serves. They are not the iMessage loop. That loop is **planned** (see section 8).

1. Open `GET /api/health`. The response is JSON and includes `ok: true`.
2. Open `/`. The page is the scaffold placeholder. It does not start a game.
3. With `DEMO_MODE` on, an admin token set, and the database configured, open `/admin`, unlock with the token, and use the demo controls:
   - **Start demo game** calls `POST /api/demo/start` and creates an `is_demo` game.
   - **Advance demo state** does not call Conductor. `app/api/demo/advance` has no route. The admin control uses a labelled stub that moves that demo game one state forward in the database.
   - **Trigger demo leak** calls `POST /api/demo/leak`, which runs Guardian on a labelled `MOCK` context. The route does not send a Linq message. The flash shows the verdict and the rule id.
   - **Mark demo payments paid** is labelled `MOCK`. The response says no money moved.

There is no public "text JOIN" step on `main`.

## 3. The seven agents

The roster in `app/admin/components/roster.tsx` lists these seven. The shared enum also contains `system`, which is not one of the seven. Model ids are environment names only. `.env.example` lists them. `lib/config/env.ts` does not yet include `NEBIUS_MODEL_ID` (the reply code reads that name from the process environment, with `NEBIUS_TEXT_MODEL` as a deprecated alias).

| Agent | What the code on main does | Model or API |
|---|---|---|
| Conductor | `handleEvent` throws `NotImplemented`. **Planned** (W1). No `a/w1-` branch is on the fork or on upstream. | None. Intended owner of the Linq loop. |
| Matchmaker | `draw` in `lib/agents/matchmaker/` builds a full assignment: everyone gives once, everyone receives once, nobody is paired with themselves, and excluded pairs are blocked both ways. Same seed, players, and exclusions produce the same draw. No network, database, model, or Linq call. Nothing on `main` calls `draw` from a route or from Conductor. Tests cover it. | None. |
| Interviewer | `startInterview` and `handleDm` throw `NotImplemented`. **Planned on main.** An implementation is on fork branch `b/w3-interviewer` and is not merged. That branch stores a wish profile, can call `describeImage` and `transcribe`, writes a short reply, and delivers through a local stub because `outbound.send` still throws. | On that branch: Nebius vision via `NEBIUS_VISION_MODEL`, OpenAI transcription via `OPENAI_TRANSCRIBE_MODEL`, and a Nebius-first text reply (`NEBIUS_MODEL_ID`, then `OPENAI_MODEL`). |
| Gift Scout | `suggest` in `lib/agents/giftscout/` loads the game, the giver's assignment, and the receiver's wishes. The default idea list is a local labelled `MOCK` list built from those likes. It does not call a model. Each idea is marked `is_mock`, and the link is left empty. It then asks `lib/ai` `reply` for one iMessage bubble. `suggest` ignores that text: it is not returned and not sent. On failure the error is logged and the saved ideas are still returned. If fewer than three ideas survive the budget filter, `suggest` throws. | Bubble wording, when the keys are set: Nebius `NEBIUS_MODEL_ID` first, then OpenAI `OPENAI_MODEL`, through `lib/ai/reply.ts`. The idea rows themselves are the local `MOCK` list. |
| Treasurer | `requestPot` writes one pot row per player who has not left, splits the budget, and tries to deliver a short DM plus an `agentpay` card (or a link part if the card send is blocked). Delivery goes through `outbound.send`. That function still throws, so Treasurer keeps one local `STUB` result per idempotency key and does not reach Linq chat. Real `POST /payment_requests` runs only when demo mode is off, the game is not a demo game, the currency is `usd`, and the share meets Linq's minimum. Otherwise the row is labelled `MOCK` and no money moves. `markDemoPaid` refuses a real Linq payment id. Agentcard is not implemented. When every remaining player has a succeeded pot row, Treasurer calls Conductor `handleEvent`, which still throws, and the call is logged `STUB`. | Linq payment-request API for a real usd share. No model. |
| Guardian | `checkOutbound` and `redact` in `lib/guardian/` are deterministic. No network, database, model, or Linq call. Rules G1–G7 block or rewrite assignment leaks, other players' names, wish snippets in the wrong chat, and early reveal wording. Missing context fails closed. `POST /api/demo/leak` runs this on a labelled `MOCK` context when `DEMO_MODE` is on and the admin token matches. It does not send a message. `outbound.send` does not call Guardian yet. That choke point is **planned** (W1). | None. |
| Santa | `reveal` throws `NotImplemented`. **Planned** (W1). Confetti and the reveal DM are not sent. | None. |

## 4. Architecture

The picture `SUBMIT.md` asks for is iMessage, then Linq, then the webhook, then the agents, then Guardian, then Linq again. On `main`, only some of those boxes exist. Dashed arrows are **planned**. Solid arrows are calls the code on `main` actually makes.

```mermaid
flowchart LR
  phone["iMessage"]
  linq["Linq Partner API"]
  hook["Webhook route"]
  conductor["Conductor"]
  matchmaker["Matchmaker.draw"]
  interviewer["Interviewer"]
  scout["Gift Scout.suggest"]
  treasurer["Treasurer.requestPot"]
  santa["Santa.reveal"]
  reply["lib/ai reply"]
  guardian["Guardian.checkOutbound"]
  leak["POST /api/demo/leak"]
  send["outbound.send"]
  pay["Linq payment_requests, real usd path only"]

  phone -.-> linq
  linq -.-> hook
  hook -.-> conductor
  conductor -.-> matchmaker
  conductor -.-> interviewer
  conductor -.-> scout
  conductor -.-> treasurer
  conductor -.-> santa
  scout --> reply
  leak --> guardian
  treasurer -.-> send
  santa -.-> send
  interviewer -.-> send
  send -.-> guardian
  guardian -.-> linq
  treasurer --> pay
```

What that means on `main`:

- `app/api/linq/` is an empty module. There is no webhook handler. `lib/db/webhook-events.ts` can claim an event id, and nothing calls it from a route.
- `lib/linq/outbound`, `lib/linq/groups`, and `lib/linq/polls` throw `NotImplemented`.
- Gift Scout calls `lib/ai` `reply` for bubble text, then drops that text. It does not call Linq. Vision and transcription live in `lib/ai` and have no caller on `main`.
- The demo leak route calls Guardian. The send path does not.
- Treasurer calls the Linq payment-request API only on the real usd path described above. Chat delivery is the local stub.

## 5. Linq features

| Feature | On main |
|---|---|
| Group chat | **Planned.** `createGameChat` throws `NotImplemented`. |
| Polls | **Planned.** `createPoll` throws `NotImplemented`. |
| Effects, including reveal confetti | **Planned.** Santa throws `NotImplemented`. No effect is attached to a send. |
| Payment request | Implemented for a real usd pot share: `POST /payment_requests` and `GET /payment_requests/{id}` in `lib/agents/treasurer/linq-payments.ts`. Demo games and `DEMO_MODE` skip this and store a `MOCK` id. |
| Payment card (`agentpay`) in the chat | The intent is built in Treasurer. It is not delivered. `outbound.send` throws, and the local stub does not call Linq. |
| Voice | **Planned.** No SIP or call-handling code. |
| Webhook subscription, signing, dedupe on the request path | **Planned.** The database helper exists. The route does not. |

`APIS.md` says polls, effects, and `agentpay` cards are iMessage only. That still matters for the planned film. It is not a behaviour `main` can show in a chat today.

## 6. Nebius

Two uses are in the code. No live call is recorded in this repo, and there is no vision screenshot to attach. `lib/ai/fixtures/` holds labelled `MOCK` responses. `lib/ai/scripts/smoke-vision.ts` can call vision when `NEBIUS_API_KEY` and `NEBIUS_VISION_MODEL` are set in the server environment. This write-up does not claim that script was run.

**Hot path (text replies).** `lib/ai/reply.ts` calls the Nebius Token Factory chat-completions API first (`NEBIUS_BASE_URL`, defaulting to the Token Factory base, and `NEBIUS_MODEL_ID`). If that call times out or errors, it calls OpenAI `OPENAI_MODEL`. Telemetry (provider, model, latency, token rate) is kept in process memory, newest first. `GET /api/ai/telemetry` returns that store. Gift Scout's bubble uses this function. No catalogue model id is committed. No measured latency is copied here.

**Vision.** `lib/ai/vision.ts` `describeImage` sends an image URL or base64 image to Nebius `NEBIUS_VISION_MODEL` and validates a short summary plus tags. It refuses to ask the model for a person's name. On `main`, Interviewer does not call it, because Interviewer throws. The unmerged `b/w3-interviewer` branch is the caller.

**Badge.** `components/nebius/NebiusModelBadge.tsx` renders the model id, the latency, and the token rate from a real completion, plus the words "open model on Nebius" (or "OpenAI fallback"). It renders nothing when those fields are missing. No page on `main` mounts it. On unmerged `b/w5-live`, `/live` polls `GET /api/ai/telemetry` and shows that badge. With no real reading it shows a chip labelled Mock. The in-memory store is per process, so a different server process has an empty badge until a reply happens there.

## 7. Luxor (W6 sandbox)

**On main, Luxor does not run.** `lib/agents/giftscout/sandbox.ts` tries to import `lib/agents/giftscout/luxor/` and call `runGiftScoutInSandbox`. That folder is absent, the import fails, and Gift Scout keeps the plain ideas with empty links. The log line says the sandbox is skipped until W6 merges.

The sandbox code is on upstream branch `a/w6-luxor` and is not merged. On that branch:

- `lib/agents/giftscout/luxor/` creates a Luxor sandbox with `@luxorai/sandbox`, writes a fixed Node script and a separate JSON input file, runs the script, reads JSON back, and closes the session.
- Without a usable `LUXOR_API_KEY`, or when the mode is mock, it returns a labelled mock result and does not open a sandbox.
- The guest script fetches a public sample product catalogue and, if that returns nothing usable, fills from a curated list embedded in the script. Those curated links are demo URLs. The script does not drive Playwright and does not open shop websites.
- A demo page at `/luxor` and `app/api/luxor/run` can show a session id and step timings on a live run. This write-up has no session id and no in-sandbox screenshot.

The function on `a/w6-luxor` takes a wish object. The hook on `main` would call it with the idea list, the budget, and the currency. Those signatures do not match, so copying the folder onto `main` without a wiring change would still fail closed and leave links empty. Wiring the two together is **planned**.

`APIS.md` describes a Playwright search inside the sandbox. The branch above does not do that.

## 8. Shipped and planned

**On main**

- App scaffold, health route, database helpers, and shared types.
- Matchmaker draw, with tests.
- Guardian rules, redaction, and the demo leak route (labelled `MOCK`, no Linq send).
- `lib/ai`: Nebius-first reply, Nebius vision, OpenAI transcription, structured JSON helper, in-memory telemetry, and the badge component (unmounted).
- Gift Scout `suggest`: local `MOCK` ideas from wishes, budget cap, empty links, optional Nebius bubble that is not sent.
- Treasurer pot rows, labelled demo payments, and a real Linq payment-request call only on the non-demo usd path. Chat delivery is a stub.
- Admin page: token lock, demo start, stub advance, real leak button, mock mark-paid, and database-backed outside-user and referral tiles. Those tiles read the database. This file does not copy their figures.

**On a branch, not on main**

- Landing page, `sms:` JOIN link, and QR: fork `b/w5-landing`.
- Public `/live` board, dashboard reads, payment-card and reveal preview states, and the Nebius badge placement: fork `b/w5-live`. The preview states for a block, a paid flip, and a reveal are labelled `MOCK` on that branch.
- Interviewer: fork `b/w3-interviewer`.
- Luxor sandbox and `/luxor`: upstream `a/w6-luxor`.

**Planned, with no implementation on main or on those branches**

- W1: signed Linq webhook, `outbound.send` (queue, idempotency, and the Guardian choke point), group chat, polls, effects, Conductor, Santa reveal with confetti, and the post-reveal share DM.
- Voice.
- Agentcard (the agent pays a merchant).
- A live JOIN from a phone that has never texted the line. The landing branch can render the link. Nothing on `main` receives the text.
- The feedback gate showing green in the app. `/admin` has a token lock. It is not the 2/2/1 gate from `SUBMIT.md`.

## 9. Real usage

No count is included. No date of use is included. No dashboard figure was read for this file. When the database is configured, `/admin` loads outside-user and referral counts through `lib/db`. Those counts are not copied here. A zero from a missing database would also be the wrong number to publish.

## 10. Feedback gate

No tester note is recorded in the repo. No product change is tied to a received note. That part of `SUBMIT.md` is still open.

## Shot list: 60-second iPhone video

Linq needs a short iPhone video. The film below is the shot list for that minute. Shots marked **planned** cannot be filmed from `main`, because the iMessage loop is not implemented. Shots marked **on main** can be filmed from the admin demo. Shots marked with a branch can be filmed only from that unmerged branch.

Keep phone numbers, tokens, keys, and assignment pairs off camera. Mask any number that appears. Demo payments stay labelled `MOCK`.

| Order | Picture | Status |
|---|---|---|
| 1 | One spoken line: Secret Santa, in iMessage. Hold the public landing page. | **Planned** on `main` (the page is the scaffold). Filmable from `b/w5-landing` once that branch is the build under test. The JOIN control on that branch is an `sms:` link, not a completed chat. |
| 2 | iPhones send JOIN. A group chat opens and Conductor welcomes them. | **Planned.** No webhook, no group create, no Conductor. |
| 3 | A budget poll in the group, then the live board updates. | **Planned** for the poll. The live board is on `b/w5-live`, and its block, paid, and reveal moments are labelled `MOCK` previews. |
| 4 | The draw. Each phone gets a private DM. The group chat does not say who has whom. | **Planned.** Matchmaker can compute a draw. Nothing sends it. |
| 5 | A photo in the DM. Nebius vision describes it. Gift Scout answers inside the budget. | **Planned** as a chat. On `main`, vision and the local `MOCK` idea list exist as functions and are not wired to a message. Luxor shop links are **planned**; the unmerged `a/w6-luxor` branch searches a sample catalogue inside a sandbox and is not connected to `suggest`. |
| 6 | Guardian moment. Trigger the demo leak. The screen shows a block and the rule id. Santa answers in character. | The leak button and the Guardian verdict are **on main**, on labelled `MOCK` names, and no iMessage is sent. Santa's in-character reply is **planned**. |
| 7 | Paid flip. A payment card in the chat turns to Paid, and the board matches. | **Planned** in chat. On `main`, demo mark-paid is `MOCK` and states that no money moved. The board's paid preview is on `b/w5-live` and is labelled `MOCK`. |
| 8 | Reveal, with confetti, then a closing frame. | **Planned.** Santa throws. The closing frame has no usage count. This write-up has none. |

A backup film that stays inside what `main` can show is shorter: health JSON, the scaffold home page, then `/admin` for demo start, the leak verdict, and the `MOCK` payment control, with a spoken line that the iMessage loop is not in this build.
