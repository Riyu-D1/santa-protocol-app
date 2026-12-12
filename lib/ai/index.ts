/**
 * Shared model helpers for Part B.
 * Server-side only: do not import this module from a Client Component.
 * Calls log the model, latency and a masked summary. They never log API keys.
 */
export { AiRequestError } from "./errors";
export type { AiOperation } from "./errors";
export type { AiLogEntry, AiLogger } from "./log";
export { describeImage, imageDescriptionSchema } from "./vision";
export type { DescribeImageOptions, ImageDescription } from "./vision";
export { transcribe } from "./transcribe";
export type { TranscribeOptions } from "./transcribe";
export { structured } from "./structured";
export type { StructuredOptions, StructuredRequest } from "./structured";
export { reply, REPLY_TIMEOUT_MS } from "./reply";
export type { ReplyMessage, ReplyOptions, ReplyRequest, ReplyResult } from "./reply";
export { lastTelemetry } from "./telemetry";
export type { Telemetry } from "./telemetry";
