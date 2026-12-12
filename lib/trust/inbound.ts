import type { DatabaseClient } from "../db/client";
import { classifyTrustKeyword } from "./keywords";
import { addSuppression, removeSuppression } from "./suppression";
import { performDeleteMe } from "./erase";
import { deletedText, deleteMeFailedText, deleteMeMustLeaveFirstText, helpTextFor, restartText, stoppedText } from "./copy";

export interface TrustHandlerDependencies {
  db?: DatabaseClient;
  /** Privacy RPC channel (injected in tests; defaults to the service client). */
  rpc?: import("./rpc").PrivacyRpc;
  /** Sends a plain system text to a chat. Injected so tests never hit a provider. */
  sendText: (input: { chatId: string; text: string }) => Promise<unknown>;
  appUrl?: string | null;
  /** Marks the player LEFT in any game they belong to. Optional; contexts vary by processor. */
  markLeft?: () => Promise<void>;
}

export interface TrustEventLike {
  chatId: string;
  senderHandle: string;
  text: string;
}

async function safeMarkLeft(markLeft?: () => Promise<void>): Promise<void> {
  if (!markLeft) return;
  try {
    await markLeft();
  } catch (error) {
    console.error("[trust] mark-left failed", { error: error instanceof Error ? error.name : "unknown" });
  }
}

/**
 * Handles carrier-grade keywords (STOP/START/HELP) and the DELETE ME privacy
 * command before any game logic runs. Returns true when the message was fully
 * consumed and the caller must stop processing it.
 *
 * STOP semantics: the number goes on the global suppression list (never texted
 * again, across all games and all providers) AND the player is marked LEFT in
 * the current game. One final confirmation text is sent — this is required by
 * carriers and explicitly permitted after opt-out.
 */
export async function handleTrustKeyword(event: TrustEventLike, deps: TrustHandlerDependencies): Promise<boolean> {
  const keyword = classifyTrustKeyword(event.text);
  if (!keyword) return false;

  if (keyword === "stop") {
    await safeMarkLeft(deps.markLeft);
    await addSuppression(event.senderHandle, "keyword_stop", deps.db);
    await deps.sendText({ chatId: event.chatId, text: stoppedText });
    return true;
  }

  if (keyword === "start") {
    await removeSuppression(event.senderHandle, deps.db);
    await deps.sendText({ chatId: event.chatId, text: restartText });
    return true;
  }

  if (keyword === "help") {
    const appUrl = deps.appUrl === undefined ? process.env.NEXT_PUBLIC_APP_URL : deps.appUrl;
    await deps.sendText({ chatId: event.chatId, text: helpTextFor(appUrl) });
    return true;
  }

  // delete_me: erase first, then confirm. Suppression is written inside
  // erasePersonalDataByPhone, and the confirmation travels the system text
  // path (which does not consult suppression), so ordering this way never
  // blocks the farewell — and a failed erasure never produces a false
  // confirmation.
  try {
    const result = await performDeleteMe(event.senderHandle, { db: deps.db, rpc: deps.rpc });
    if (result.outcome === "must_leave_first") {
      await deps.sendText({ chatId: event.chatId, text: deleteMeMustLeaveFirstText });
      return true;
    }
    await deps.sendText({ chatId: event.chatId, text: deletedText });
  } catch (error) {
    console.error("[trust] delete-me erasure failed", { error: error instanceof Error ? error.name : "unknown" });
    try {
      await deps.sendText({ chatId: event.chatId, text: deleteMeFailedText });
    } catch {
      // Nothing more we can do from here; the failure is logged above.
    }
  }
  return true;
}
