export { classifyTrustKeyword, isOptOutKeyword, type TrustKeyword } from "./keywords";
export {
  normalisePhone,
  hashPhone,
  encryptPhone,
  decryptPhone,
  last4,
  phoneKeyIsDefault
} from "./phone-crypto";
export { moderateText, checkRateLimit, type ModerationResult, type RateLimitResult } from "./moderation";
export { erasePersonalDataByPhone, type EraseResult } from "./delete";
export {
  disclosureLine,
  helpTextFor,
  stoppedText,
  restartText,
  deletedText,
  rateLimitedText,
  withFirstMessageDisclosure
} from "./copy";

export {
  normaliseHandle,
  handleHash,
  handleLast4,
  maskHandle,
  isEmailHandle,
  hashSalt,
  MissingHashSaltError
} from "./handles";
export { isOptedOut, filterOptedOut, recordOptOut, liftOptOut } from "./opt-outs";
export { classifyPrivacyKeyword, type PrivacyKeyword } from "./keywords";
export {
  contactEmail,
  deleteMeMustLeaveFirstText,
  deleteMeFailedText,
  helpText
} from "./copy";
export { redactLogText, safeLogFields, containsHandleShape } from "./logging";
export { checkInboundRateLimit } from "./moderation";
export { assessDeleteMe, performDeleteMe, type DeleteMeOutcome } from "./erase";
export { runRetentionSweep } from "./retention";
export { createPrivacyRpc, type PrivacyRpc } from "./rpc";
