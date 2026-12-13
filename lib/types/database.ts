import { z } from "zod";
import {
  agentNameSchema,
  exclusionReasonSchema,
  gameStateSchema,
  giftIdeaSourceSchema,
  guardianVerdictSchema,
  joinedViaSchema,
  messageDirectionSchema,
  messageKindSchema,
  outboxStatusSchema,
  paymentPurposeSchema,
  paymentStatusSchema,
  playerStateSchema,
  pollPurposeSchema,
  inboundJobStatusSchema,
  jobStatusSchema,
  scheduledTaskStatusSchema,
  webhookEventStatusSchema,
  wishSourceSchema
} from "./enums";

const uuidSchema = z.string().uuid();
const timestampSchema = z.string();
const currencySchema = z.string().length(3);
const jsonObjectSchema = z.record(z.unknown());

export type DbInsert<
  Row extends { id: string; created_at: string; updated_at: string },
  OptionalKeys extends keyof Row = never
> = Omit<Row, "id" | "created_at" | "updated_at" | OptionalKeys> &
  Partial<Pick<Row, "id" | "created_at" | "updated_at" | OptionalKeys>>;

export type DbUpdate<Row> = Partial<Omit<Row, "id" | "created_at" | "updated_at">>;

export const gameSchema = z.object({
  id: uuidSchema,
  code: z.string().min(1),
  name: z.string().min(1),
  organiser_player_id: uuidSchema.nullable(),
  state: gameStateSchema,
  budget_minor: z.number().int(),
  currency: currencySchema,
  exchange_date: timestampSchema.nullable(),
  join_deadline: timestampSchema.nullable(),
  group_chat_id: z.string().nullable(),
  budget_poll_message_id: z.string().nullable(),
  rules_json: jsonObjectSchema,
  is_demo: z.boolean(),
  ref_code: z.string().min(1),
  referred_by_game_id: uuidSchema.nullable(),
  host_handle: z.preprocess((value) => value ?? null, z.string().nullable()),
  version: z.preprocess((value) => value ?? 1, z.number().int().nonnegative()),
  finished_at: z.preprocess((value) => value ?? null, timestampSchema.nullable()),
  cancelled_at: z.preprocess((value) => value ?? null, timestampSchema.nullable()),
  viewer_token_hash: z.preprocess((value) => value ?? null, z.string().nullable()),
  show_pairs: z.preprocess((value) => value ?? false, z.boolean()),
  group_ref: z.preprocess((value) => value ?? null, z.string().nullable()),
  player_cap: z.preprocess((value) => value ?? 30, z.number().int().positive()),
  draw_announced_at: z.preprocess((value) => value ?? null, timestampSchema.nullable()),
  drawn_at: z.preprocess((value) => value ?? null, timestampSchema.nullable()),
  purged_at: z.preprocess((value) => value ?? null, timestampSchema.nullable()),
  created_at: timestampSchema,
  updated_at: timestampSchema
});
export type Game = z.infer<typeof gameSchema>;
export type GameInsert = DbInsert<
  Game,
  | "organiser_player_id"
  | "state"
  | "budget_minor"
  | "currency"
  | "exchange_date"
  | "join_deadline"
  | "group_chat_id"
  | "budget_poll_message_id"
  | "rules_json"
  | "is_demo"
  | "ref_code"
  | "referred_by_game_id"
  | "host_handle"
  | "version"
  | "finished_at"
  | "cancelled_at"
  | "viewer_token_hash"
  | "show_pairs"
  | "group_ref"
  | "player_cap"
  | "draw_announced_at"
  | "drawn_at"
  | "purged_at"
>;
export type GameUpdate = DbUpdate<Game>;

export const playerSchema = z.object({
  id: uuidSchema,
  game_id: uuidSchema,
  handle: z.string().min(1),
  display_name: z.string().min(1),
  dm_chat_id: z.string().nullable(),
  state: playerStateSchema,
  consented_at: timestampSchema.nullable(),
  is_outside_user: z.boolean(),
  joined_via: joinedViaSchema,
  handle_normalised: z.preprocess((value) => value ?? null, z.string().nullable()),
  name_set_at: z.preprocess((value) => value ?? null, timestampSchema.nullable()),
  last_interaction_at: z.preprocess((value) => value ?? null, timestampSchema.nullable()),
  left_at: z.preprocess((value) => value ?? null, timestampSchema.nullable()),
  reminded_no_name_at: z.preprocess((value) => value ?? null, timestampSchema.nullable()),
  created_at: timestampSchema,
  updated_at: timestampSchema
});
export type Player = z.infer<typeof playerSchema>;
export type PlayerInsert = DbInsert<
  Player,
  | "dm_chat_id"
  | "state"
  | "consented_at"
  | "is_outside_user"
  | "handle_normalised"
  | "name_set_at"
  | "last_interaction_at"
  | "left_at"
  | "reminded_no_name_at"
>;
export type PlayerUpdate = DbUpdate<Player>;

export const exclusionSchema = z.object({
  id: uuidSchema,
  game_id: uuidSchema,
  player_a: uuidSchema,
  player_b: uuidSchema,
  reason: exclusionReasonSchema,
  created_at: timestampSchema,
  updated_at: timestampSchema
});
export type Exclusion = z.infer<typeof exclusionSchema>;
export type ExclusionInsert = DbInsert<Exclusion>;
export type ExclusionUpdate = DbUpdate<Exclusion>;

export const assignmentSchema = z.object({
  id: uuidSchema,
  game_id: uuidSchema,
  giver_id: uuidSchema,
  receiver_id: uuidSchema,
  drawn_at: timestampSchema,
  seed: z.string().min(1),
  created_at: timestampSchema,
  updated_at: timestampSchema
});
export type Assignment = z.infer<typeof assignmentSchema>;
export type AssignmentInsert = DbInsert<Assignment, "drawn_at">;
export type AssignmentUpdate = DbUpdate<Assignment>;

export const wishSchema = z.object({
  id: uuidSchema,
  game_id: uuidSchema,
  player_id: uuidSchema,
  likes: z.array(z.string()),
  dislikes: z.array(z.string()),
  sizes_json: jsonObjectSchema,
  notes: z.string().nullable(),
  source: wishSourceSchema,
  raw_ref: z.string().nullable(),
  vision_summary: z.string().nullable(),
  created_at: timestampSchema,
  updated_at: timestampSchema
});
export type Wish = z.infer<typeof wishSchema>;
export type WishInsert = DbInsert<
  Wish,
  "likes" | "dislikes" | "sizes_json" | "notes" | "raw_ref" | "vision_summary"
>;
export type WishUpdate = DbUpdate<Wish>;
export type WishProfile = Wish;

export const giftIdeaSchema = z.object({
  id: uuidSchema,
  game_id: uuidSchema,
  receiver_id: uuidSchema,
  giver_id: uuidSchema,
  title: z.string().min(1),
  why: z.string().min(1),
  est_price_minor: z.number().int(),
  currency: currencySchema,
  url: z.string().nullable(),
  source: giftIdeaSourceSchema,
  is_mock: z.boolean(),
  created_at: timestampSchema,
  updated_at: timestampSchema
});
export type GiftIdea = z.infer<typeof giftIdeaSchema>;
export type GiftIdeaInsert = DbInsert<GiftIdea, "url" | "is_mock">;
export type GiftIdeaUpdate = DbUpdate<GiftIdea>;

export const paymentSchema = z.object({
  id: uuidSchema,
  game_id: uuidSchema,
  player_id: uuidSchema,
  purpose: paymentPurposeSchema,
  amount_minor: z.number().int(),
  currency: currencySchema,
  linq_payment_request_id: z.string().nullable(),
  checkout_url: z.string().nullable(),
  status: paymentStatusSchema,
  card_message_id: z.string().nullable(),
  paid_at: timestampSchema.nullable(),
  created_at: timestampSchema,
  updated_at: timestampSchema
});
export type Payment = z.infer<typeof paymentSchema>;
export type PaymentInsert = DbInsert<
  Payment,
  "linq_payment_request_id" | "checkout_url" | "status" | "card_message_id" | "paid_at"
>;
export type PaymentUpdate = DbUpdate<Payment>;

export const agentcardSchema = z.object({
  id: uuidSchema,
  game_id: uuidSchema,
  player_id: uuidSchema,
  linq_payment_id: z.string().nullable(),
  cap_minor: z.number().int(),
  status: z.string().min(1),
  created_at: timestampSchema,
  updated_at: timestampSchema
});
export type Agentcard = z.infer<typeof agentcardSchema>;
export type AgentcardInsert = DbInsert<Agentcard, "linq_payment_id">;
export type AgentcardUpdate = DbUpdate<Agentcard>;

export const messageSchema = z.object({
  id: uuidSchema,
  game_id: uuidSchema,
  player_id: uuidSchema.nullable(),
  chat_id: z.string().min(1),
  direction: messageDirectionSchema,
  linq_message_id: z.string().nullable(),
  kind: messageKindSchema,
  body_redacted: z.string(),
  agent: agentNameSchema,
  guardian_verdict: guardianVerdictSchema,
  created_at: timestampSchema,
  updated_at: timestampSchema
});
export type Message = z.infer<typeof messageSchema>;
export type MessageInsert = DbInsert<Message, "player_id" | "linq_message_id" | "guardian_verdict">;
export type MessageUpdate = DbUpdate<Message>;

export const guardianEventSchema = z.object({
  id: uuidSchema,
  game_id: uuidSchema,
  intended_chat_id: z.string().min(1),
  intended_text_hash: z.string().min(1),
  intended_text_redacted: z.string(),
  rule_id: z.string().min(1),
  verdict: guardianVerdictSchema,
  reason: z.string(),
  created_at: timestampSchema,
  updated_at: timestampSchema
});
export type GuardianEvent = z.infer<typeof guardianEventSchema>;
export type GuardianEventInsert = DbInsert<GuardianEvent>;
export type GuardianEventUpdate = DbUpdate<GuardianEvent>;

export const webhookEventSchema = z.object({
  event_id: z.string().min(1),
  message_id: z.string().nullable(),
  type: z.string().min(1),
  received_at: timestampSchema,
  processed_at: timestampSchema.nullable(),
  status: webhookEventStatusSchema,
  payload_json: jsonObjectSchema.nullable(),
  attempts: z.number().int().nonnegative(),
  created_at: timestampSchema,
  updated_at: timestampSchema
});
export type WebhookEvent = z.infer<typeof webhookEventSchema>;
export type WebhookEventInsert = Omit<WebhookEvent, "received_at" | "processed_at" | "status" | "attempts" | "payload_json" | "created_at" | "updated_at"> &
  Partial<Pick<WebhookEvent, "received_at" | "processed_at" | "status" | "attempts" | "payload_json" | "created_at" | "updated_at">>;
export type WebhookEventUpdate = Partial<Pick<WebhookEvent, "message_id" | "type" | "processed_at" | "status" | "payload_json" | "attempts">>;

export const pollOptionSchema = z.object({
  option_id: z.string().min(1),
  text: z.string().min(1),
  votes: z.number().int().nonnegative()
});
export type PollOption = z.infer<typeof pollOptionSchema>;

export const pollSchema = z.object({
  id: uuidSchema,
  game_id: uuidSchema,
  purpose: pollPurposeSchema,
  linq_message_id: z.string().min(1),
  options_json: z.array(pollOptionSchema),
  closes_at: timestampSchema,
  result_option_id: z.string().nullable(),
  created_at: timestampSchema,
  updated_at: timestampSchema
});
export type Poll = z.infer<typeof pollSchema>;
export type PollInsert = DbInsert<Poll, "result_option_id">;
export type PollUpdate = DbUpdate<Poll>;

export const outboxSchema = z.object({
  id: uuidSchema,
  game_id: z.preprocess((value) => value ?? null, uuidSchema.nullable()),
  chat_id: z.string().min(1),
  payload_json: jsonObjectSchema,
  not_before: timestampSchema,
  status: outboxStatusSchema,
  attempts: z.number().int().nonnegative(),
  idempotency_key: z.string().min(1),
  next_attempt_at: z.preprocess((value) => value ?? null, timestampSchema.nullable()),
  claimed_at: z.preprocess((value) => value ?? null, timestampSchema.nullable()),
  provider: z.preprocess((value) => value ?? null, z.string().nullable()),
  recipient_hash: z.preprocess((value) => value ?? null, z.string().nullable()),
  created_at: timestampSchema,
  updated_at: timestampSchema
});
export type OutboxMessage = z.infer<typeof outboxSchema>;
export type OutboxMessageInsert = DbInsert<
  OutboxMessage,
  "game_id" | "not_before" | "status" | "attempts" | "next_attempt_at" | "claimed_at" | "provider" | "recipient_hash"
>;
export type OutboxMessageUpdate = DbUpdate<OutboxMessage>;

export const agentRunSchema = z.object({
  id: uuidSchema,
  game_id: uuidSchema,
  agent: agentNameSchema,
  input_ref: z.string().nullable(),
  output_summary: z.string().nullable(),
  model: z.string().nullable(),
  latency_ms: z.number().int().nonnegative().nullable(),
  error: z.string().nullable(),
  created_at: timestampSchema,
  updated_at: timestampSchema
});
export type AgentRun = z.infer<typeof agentRunSchema>;
export type AgentRunInsert = DbInsert<
  AgentRun,
  "input_ref" | "output_summary" | "model" | "latency_ms" | "error"
>;
export type AgentRunUpdate = DbUpdate<AgentRun>;

export const agentEventSchema = z.object({
  id: uuidSchema,
  game_id: uuidSchema,
  agent: agentNameSchema,
  kind: z.string().min(1).max(40),
  summary: z.string().min(1).max(180),
  created_at: timestampSchema
});
export type AgentEvent = z.infer<typeof agentEventSchema>;
export type AgentEventInsert = {
  game_id: string;
  agent: AgentEvent["agent"];
  kind: string;
  summary: string;
};

export const jobSchema = z.object({
  id: uuidSchema,
  kind: z.string().min(1),
  payload_json: jsonObjectSchema,
  run_at: timestampSchema,
  status: jobStatusSchema,
  attempts: z.number().int().nonnegative(),
  max_attempts: z.number().int().positive(),
  last_error: z.string().nullable(),
  idempotency_key: z.string().min(1),
  created_at: timestampSchema,
  updated_at: timestampSchema
});
export type Job = z.infer<typeof jobSchema>;
export type JobInsert = DbInsert<Job, "run_at" | "status" | "attempts" | "max_attempts" | "last_error" | "payload_json">;
export type JobUpdate = DbUpdate<Job>;

// WS-A: durable inbound webhook job. The webhook stores the payload and
// returns 200 fast; processors claim queued jobs by dedupe-safe conditional
// updates, so replays and double delivery are harmless.
export const inboundJobSchema = z.object({
  id: uuidSchema,
  provider: z.string().min(1),
  game_id: uuidSchema.nullable(),
  payload_json: jsonObjectSchema,
  status: inboundJobStatusSchema,
  attempts: z.number().int().nonnegative(),
  run_at: timestampSchema,
  dedupe_key: z.string().min(1),
  last_error: z.string().nullable(),
  created_at: timestampSchema,
  updated_at: timestampSchema
});
export type InboundJob = z.infer<typeof inboundJobSchema>;
export type InboundJobInsert = DbInsert<InboundJob, "game_id" | "status" | "attempts" | "last_error">;
export type InboundJobUpdate = DbUpdate<InboundJob>;

// WS-A: scheduled wake-up task. Anything that must happen later (draw,
// join deadline, retention purge) exists as a row, so a crashed or cold
// serverless instance never loses the future.
export const scheduledTaskSchema = z.object({
  id: uuidSchema,
  game_id: uuidSchema.nullable(),
  kind: z.string().min(1),
  payload_json: jsonObjectSchema,
  run_at: timestampSchema,
  status: scheduledTaskStatusSchema,
  attempts: z.number().int().nonnegative(),
  dedupe_key: z.string().nullable(),
  last_error: z.string().nullable(),
  created_at: timestampSchema,
  updated_at: timestampSchema
});
export type ScheduledTask = z.infer<typeof scheduledTaskSchema>;
export type ScheduledTaskInsert = DbInsert<
  ScheduledTask,
  "game_id" | "status" | "attempts" | "dedupe_key" | "last_error"
>;
export type ScheduledTaskUpdate = DbUpdate<ScheduledTask>;

// WS-A: STOP/do-not-contact list, keyed by a salted SHA-256 of the handle so
// the plaintext handle is never stored for opted-out people.
export const optOutSchema = z.object({
  handle_hash: z.string().min(1),
  handle_last4: z.string(),
  source: z.string().min(1),
  opted_out_at: timestampSchema,
  lifted_at: timestampSchema.nullable(),
  created_at: timestampSchema,
  updated_at: timestampSchema
});
export type OptOut = z.infer<typeof optOutSchema>;
export type OptOutInsert = Omit<OptOut, "handle_last4" | "source" | "opted_out_at" | "lifted_at" | "created_at" | "updated_at"> &
  Partial<Pick<OptOut, "handle_last4" | "source" | "opted_out_at" | "lifted_at" | "created_at" | "updated_at">>;
export type OptOutUpdate = Partial<Omit<OptOut, "handle_hash" | "created_at" | "updated_at">>;

// WS-A: provider send-window pacing row. The unique (scope, key, window_start)
// triple plus conditional increments make rate limiting correct across
// concurrent serverless instances.
export const sendWindowSchema = z.object({
  id: uuidSchema,
  scope: z.string().min(1),
  key: z.string().min(1),
  window_start: timestampSchema,
  count: z.number().int().nonnegative(),
  created_at: timestampSchema,
  updated_at: timestampSchema
});
export type SendWindow = z.infer<typeof sendWindowSchema>;
export type SendWindowInsert = DbInsert<SendWindow, "count">;
export type SendWindowUpdate = DbUpdate<SendWindow>;

export interface DatabaseTables {
  inbound_jobs: InboundJob;
  scheduled_tasks: ScheduledTask;
  opt_outs: OptOut;
  send_windows: SendWindow;
  jobs: Job;
  games: Game;
  players: Player;
  exclusions: Exclusion;
  assignments: Assignment;
  wishes: Wish;
  gift_ideas: GiftIdea;
  payments: Payment;
  agentcards: Agentcard;
  messages: Message;
  guardian_events: GuardianEvent;
  webhook_events: WebhookEvent;
  polls: Poll;
  outbox: OutboxMessage;
  agent_runs: AgentRun;
  agent_events: AgentEvent;
}
