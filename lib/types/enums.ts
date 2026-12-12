import { z } from "zod";

export const gameStates = [
  "DRAFT",
  "OPEN",
  "POLLING",
  "LOCKED",
  "DRAWN",
  "INTERVIEWING",
  "COLLECTING",
  "READY",
  "REVEALED",
  "CLOSED",
  "CANCELLED",
  "EXPIRED",
  "FINISHED"
] as const;
export const gameStateSchema = z.enum(gameStates);
export type GameState = z.infer<typeof gameStateSchema>;

export const playerStates = ["JOINED", "CONSENTED", "INTERVIEWED", "PAID", "REVEALED", "LEFT"] as const;
export const playerStateSchema = z.enum(playerStates);
export type PlayerState = z.infer<typeof playerStateSchema>;

export const paymentStatuses = ["requested", "succeeded", "canceled", "expired", "failed"] as const;
export const paymentStatusSchema = z.enum(paymentStatuses);
export type PaymentStatus = z.infer<typeof paymentStatusSchema>;

export const joinedViaValues = ["sms_link", "manual"] as const;
export const joinedViaSchema = z.enum(joinedViaValues);
export type JoinedVia = z.infer<typeof joinedViaSchema>;

export const exclusionReasons = ["couple", "sibling", "manual"] as const;
export const exclusionReasonSchema = z.enum(exclusionReasons);
export type ExclusionReason = z.infer<typeof exclusionReasonSchema>;

export const wishSources = ["text", "photo", "voice"] as const;
export const wishSourceSchema = z.enum(wishSources);
export type WishSource = z.infer<typeof wishSourceSchema>;

export const giftIdeaSources = ["llm", "search"] as const;
export const giftIdeaSourceSchema = z.enum(giftIdeaSources);
export type GiftIdeaSource = z.infer<typeof giftIdeaSourceSchema>;

export const paymentPurposes = ["pot", "gift"] as const;
export const paymentPurposeSchema = z.enum(paymentPurposes);
export type PaymentPurpose = z.infer<typeof paymentPurposeSchema>;

export const messageDirections = ["in", "out"] as const;
export const messageDirectionSchema = z.enum(messageDirections);
export type MessageDirection = z.infer<typeof messageDirectionSchema>;

export const messageKinds = ["text", "media", "poll", "card", "effect"] as const;
export const messageKindSchema = z.enum(messageKinds);
export type MessageKind = z.infer<typeof messageKindSchema>;

export const agentNames = [
  "conductor",
  "matchmaker",
  "interviewer",
  "giftscout",
  "treasurer",
  "guardian",
  "santa",
  "system"
] as const;
export const agentNameSchema = z.enum(agentNames);
export type AgentName = z.infer<typeof agentNameSchema>;

export const guardianVerdicts = ["allowed", "blocked", "rewritten", "na"] as const;
export const guardianVerdictSchema = z.enum(guardianVerdicts);
export type GuardianVerdict = z.infer<typeof guardianVerdictSchema>;

export const webhookEventStatuses = ["received", "processed", "failed", "duplicate"] as const;
export const webhookEventStatusSchema = z.enum(webhookEventStatuses);
export type WebhookEventStatus = z.infer<typeof webhookEventStatusSchema>;

export const pollPurposes = ["budget", "date", "theme"] as const;
export const pollPurposeSchema = z.enum(pollPurposes);
export type PollPurpose = z.infer<typeof pollPurposeSchema>;

export const outboxStatuses = ["queued", "sending", "sent", "failed", "dead"] as const;
export const outboxStatusSchema = z.enum(outboxStatuses);
export type OutboxStatus = z.infer<typeof outboxStatusSchema>;

export const jobStatuses = ["queued", "running", "done", "failed", "dead"] as const;
export const jobStatusSchema = z.enum(jobStatuses);
export type JobStatus = z.infer<typeof jobStatusSchema>;

// WS-A: durable inbound webhook job statuses.
export const inboundJobStatuses = ["queued", "claimed", "done", "failed", "dead"] as const;
export const inboundJobStatusSchema = z.enum(inboundJobStatuses);
export type InboundJobStatus = z.infer<typeof inboundJobStatusSchema>;

// WS-A: scheduled wake-up task statuses (cancelled when no longer needed).
export const scheduledTaskStatuses = ["queued", "claimed", "done", "failed", "dead", "cancelled"] as const;
export const scheduledTaskStatusSchema = z.enum(scheduledTaskStatuses);
export type ScheduledTaskStatus = z.infer<typeof scheduledTaskStatusSchema>;
