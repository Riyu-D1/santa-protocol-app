import { agentRuns } from "../../db/agent-runs";
import { getDatabaseClient, type DatabaseClient } from "../../db/client";
import { players } from "../../db/players";
import { wishes } from "../../db/wishes";
import type { EventMedia, OutboundIntent, Player, Wish, WishProfile, WishSource } from "../../types";
import { VISION_PROMPT, defaultAi, type InterviewerAi } from "./ai-adapter";
import {
  interviewerSystemPrompt,
  reply as replyViaAdapter,
  telemetrySummary,
  type ReplyRequest,
  type ReplyResult,
  type ReplyTelemetry
} from "./reply-adapter";
import {
  emptyFacts,
  extractWishFacts,
  isInterviewComplete,
  mergeFacts,
  nextTopic,
  type Topic,
  type WishFacts
} from "./extract";
import { enforceMessageRules, maskPhone } from "./format";
import {
  followUpCopy,
  intentFor,
  isOptOut,
  openingCopy,
  optOutCopy,
  replyPurpose
} from "./messages";
import { deliver as deliverStub } from "./outbound-stub";

export interface InterviewTurn {
  profile: WishProfile;
  intents: OutboundIntent[];
}

export interface InterviewerOptions {
  client?: DatabaseClient;
  ai?: InterviewerAi;
  deliver?: (intents: OutboundIntent[]) => Promise<OutboundIntent[]>;
  reply?: (input: ReplyRequest) => Promise<ReplyResult>;
}

export class InterviewerError extends Error {
  readonly code: "PLAYER_NOT_FOUND" | "PLAYER_NOT_IN_GAME" | "MISSING_DM_CHAT";

  constructor(code: InterviewerError["code"], message: string) {
    super(message);
    this.name = "InterviewerError";
    this.code = code;
  }
}

const TOPICS: readonly Topic[] = ["likes", "dislikes", "sizes", "nogos"];

function isTopic(value: string): value is Topic {
  return (TOPICS as readonly string[]).includes(value);
}

function readStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function normaliseForValidation(value: string): string {
  return value.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
}

function questionCount(text: string): number {
  return text.match(/\?/g)?.length ?? 0;
}

function examplePhrases(draft: string): string[] {
  const match = /(?:for example|such as)\s+([^?.!]+)/i.exec(draft);
  if (!match?.[1]) return [];
  return match[1]
    .split(/\s*,\s*|\s+or\s+|\s+and\s+/i)
    .map((item) => normaliseForValidation(item).replace(/[.!?]+$/g, ""))
    .filter((item) => item.length > 1);
}

function savedItems(draft: string): string[] {
  const match = /\bSaved:\s*([^.!?]+)/i.exec(draft);
  if (!match?.[1]) return [];
  return match[1]
    .split(/\s*,\s*|\s+and\s+/i)
    .map((item) => normaliseForValidation(item).replace(/…+$/g, "").trim())
    .filter((item) => item.length > 1);
}

function contentWords(text: string): Set<string> {
  const ignored = new Set([
    "about",
    "been",
    "have",
    "question",
    "example",
    "that",
    "there",
    "this",
    "what",
    "with",
    "would",
    "your"
  ]);
  return new Set(
    (normaliseForValidation(text).match(/[a-z0-9']+/g) ?? []).filter((word) => word.length >= 4 && !ignored.has(word))
  );
}

function preservesCriticalMeaning(draft: string, candidate: string): boolean {
  const normalisedDraft = normaliseForValidation(draft);
  const normalisedCandidate = normaliseForValidation(candidate);
  if (!normalisedCandidate) return false;

  let hasSpecificChecks = false;
  const passes = (condition: boolean): boolean => {
    hasSpecificChecks = true;
    return condition;
  };

  if (normalisedDraft.includes("interview is starting")) {
    if (
      !passes(
        normalisedCandidate.includes("santa protocol") &&
          normalisedCandidate.includes("interviewer") &&
          normalisedCandidate.includes("interview") &&
          /\b(start|starting|begin|beginning)\b/.test(normalisedCandidate)
      )
    ) {
      return false;
    }
    if (!passes(normalisedCandidate.includes("draw") && /\b(done|complete|completed|finished)\b/.test(normalisedCandidate))) {
      return false;
    }
  }

  if (normalisedDraft.includes("one question at a time")) {
    if (
      !passes(
        normalisedCandidate.includes("question") &&
          normalisedCandidate.includes("short") &&
          normalisedCandidate.includes("skip") &&
          normalisedCandidate.includes("stop") &&
          /\b(leave|leaves|exit|ends?|opt out)\b/.test(normalisedCandidate)
      )
    ) {
      return false;
    }
  }

  if (questionCount(draft) > 0) {
    if (!passes(questionCount(candidate) === questionCount(draft))) return false;

    if (normalisedDraft.includes("what do you like")) {
      if (!passes(/\b(like|love|enjoy|fancy)\b/.test(normalisedCandidate))) return false;
    }
    if (normalisedDraft.includes("rather not receive")) {
      if (!passes(/\b(rather not|dislike|avoid|not receive)\b/.test(normalisedCandidate))) return false;
    }
    if (normalisedDraft.includes("size or colour")) {
      if (!passes(/\b(size|colour)\b/.test(normalisedCandidate))) return false;
    }
    if (normalisedDraft.includes("no-gos")) {
      if (!passes(/\b(no-gos|no gos|hard nos|hard no|avoid)\b/.test(normalisedCandidate))) return false;
    }

    const examples = examplePhrases(draft);
    if (examples.length > 0) {
      const hasExampleMarker = /(?:\bfor example\b|\bsuch as\b|\bexample\b|\be\.g\.)/.test(normalisedCandidate);
      if (!passes(hasExampleMarker && examples.some((example) => normalisedCandidate.includes(example)))) return false;
    }
  }

  const saved = savedItems(draft);
  if (saved.length > 0) {
    if (
      !passes(/\b(saved|noted|got it|on your list|on the list|remembered)\b/.test(normalisedCandidate)) ||
      !saved.every((item) => normalisedCandidate.includes(item))
    ) {
      return false;
    }
  }

  if (normalisedDraft.includes("no preference noted")) {
    if (!passes(normalisedCandidate.includes("no preference") || normalisedCandidate.includes("nothing noted"))) {
      return false;
    }
  }

  if (normalisedDraft.includes("gift scout")) {
    if (
      !passes(
        normalisedCandidate.includes("draw") &&
          /\b(done|complete|completed|finished)\b/.test(normalisedCandidate) &&
          normalisedCandidate.includes("gift scout") &&
          normalisedCandidate.includes("secret") &&
          normalisedCandidate.includes("santa") &&
          normalisedCandidate.includes("reveal") &&
          normalisedCandidate.includes("interview") &&
          (normalisedCandidate.includes("payment") || normalisedCandidate.includes("paid")) &&
          /\b(once|when|after)\b/.test(normalisedCandidate)
      )
    ) {
      return false;
    }
  }

  if (normalisedDraft.includes("already got your list")) {
    if (!passes(normalisedCandidate.includes("list") && /\b(private|secret|safe)\b/.test(normalisedCandidate))) {
      return false;
    }
  }

  if (normalisedDraft.includes("couldn't read that")) {
    if (!passes(/\b(couldn't|could not|unable)\b/.test(normalisedCandidate) && normalisedCandidate.includes("read"))) {
      return false;
    }
    if (normalisedDraft.includes("photo") && !passes(normalisedCandidate.includes("photo"))) return false;
    if (normalisedDraft.includes("voice") && !passes(normalisedCandidate.includes("voice"))) return false;
  }

  if (normalisedDraft.includes("you're out")) {
    if (
      !passes(
        normalisedCandidate.includes("out") &&
          (normalisedCandidate.includes("won't message") ||
            normalisedCandidate.includes("not message") ||
            normalisedCandidate.includes("no more messages"))
      )
    ) {
      return false;
    }
  }

  if (hasSpecificChecks) return true;

  const draftWords = contentWords(draft);
  if (draftWords.size === 0) return true;
  const candidateWords = contentWords(candidate);
  return [...draftWords].some((word) => candidateWords.has(word));
}

export function factsFromWish(wish: Wish): WishFacts {
  const facts = emptyFacts();
  facts.likes = [...wish.likes];
  facts.dislikes = [...wish.dislikes];
  facts.sizes = readStrings(wish.sizes_json.sizes);
  facts.colours = readStrings(wish.sizes_json.colours);
  facts.noGos = readStrings(wish.sizes_json.no_gos);
  facts.answered = readStrings(wish.sizes_json.answered).filter(isTopic);
  if (facts.likes.length > 0) facts.answered = mergeFacts(facts, { ...emptyFacts(), answered: ["likes"] }).answered;
  if (facts.dislikes.length > 0) facts.answered = mergeFacts(facts, { ...emptyFacts(), answered: ["dislikes"] }).answered;
  if (facts.sizes.length > 0) facts.answered = mergeFacts(facts, { ...emptyFacts(), answered: ["sizes"] }).answered;
  if (facts.noGos.length > 0) facts.answered = mergeFacts(facts, { ...emptyFacts(), answered: ["nogos"] }).answered;
  return facts;
}

function sizesJson(facts: WishFacts): Record<string, unknown> {
  return {
    sizes: facts.sizes,
    colours: facts.colours,
    no_gos: facts.noGos,
    answered: facts.answered
  };
}

function notesFor(facts: WishFacts): string | null {
  return facts.noGos.length > 0 ? `No-gos: ${facts.noGos.join(", ")}` : null;
}

function preferSource(current: WishSource | null, next: WishSource): WishSource {
  const rank: Record<WishSource, number> = { text: 0, voice: 1, photo: 2 };
  if (!current) return next;
  return rank[next] >= rank[current] ? next : current;
}

function isImage(media: EventMedia): boolean {
  const mime = media.mime.toLowerCase();
  const kind = media.kind.toLowerCase();
  return mime.startsWith("image/") || kind === "image" || kind === "photo";
}

function isAudio(media: EventMedia): boolean {
  const mime = media.mime.toLowerCase();
  const kind = media.kind.toLowerCase();
  return mime.startsWith("audio/") || kind === "audio" || kind === "voice" || kind === "voice_note";
}

async function requirePlayer(client: DatabaseClient, gameId: string, playerId: string): Promise<Player> {
  const player = await players.getById(playerId, client);
  if (!player) throw new InterviewerError("PLAYER_NOT_FOUND", "Player not found");
  if (player.game_id !== gameId) throw new InterviewerError("PLAYER_NOT_IN_GAME", "Player is not in this game");
  return player;
}

function requireChat(player: Player): string {
  if (!player.dm_chat_id) throw new InterviewerError("MISSING_DM_CHAT", "Player has no DM chat yet");
  return player.dm_chat_id;
}

async function forbiddenNames(client: DatabaseClient, gameId: string, playerId: string): Promise<string[]> {
  const roster = await players.listByGame(gameId, client);
  return roster
    .filter((person) => person.id !== playerId)
    .flatMap((person) => [person.display_name, person.handle]);
}

async function latestWish(client: DatabaseClient, gameId: string, playerId: string): Promise<Wish | null> {
  const rows = await wishes.listByPlayer(playerId, client);
  return rows.find((row) => row.game_id === gameId) ?? null;
}

async function saveFacts(
  client: DatabaseClient,
  gameId: string,
  playerId: string,
  existing: Wish | null,
  facts: WishFacts,
  source: WishSource,
  vision: string | null
): Promise<WishProfile> {
  const patch = {
    likes: facts.likes,
    dislikes: facts.dislikes,
    sizes_json: sizesJson(facts),
    notes: notesFor(facts),
    source: preferSource(existing?.source ?? null, source),
    vision_summary: vision ?? existing?.vision_summary ?? null
  };

  if (!existing) {
    return wishes.create({ game_id: gameId, player_id: playerId, raw_ref: null, ...patch }, client);
  }

  const updated = await wishes.update(existing.id, patch, client);
  if (!updated) throw new InterviewerError("PLAYER_NOT_FOUND", "Wish profile could not be saved");
  return updated;
}

async function recordRun(
  client: DatabaseClient,
  gameId: string,
  playerId: string,
  summary: string,
  model: string | null,
  latencyMs: number | null,
  error: string | null
): Promise<void> {
  await agentRuns.create(
    {
      game_id: gameId,
      agent: "interviewer",
      input_ref: `player:${playerId}`,
      output_summary: maskPhone(summary),
      model,
      latency_ms: latencyMs,
      error
    },
    client
  );
}

interface MediaRead {
  corpus: string;
  source: WishSource;
  vision: string | null;
  model: string | null;
  latencyMs: number;
  errors: string[];
  mediaFailure: "photo" | "voice" | "media" | null;
}

function mediaError(kind: "vision" | "transcription", error: unknown): string {
  const name = error instanceof Error && error.name ? error.name : "unknown";
  return `${kind}_failed:${name}`;
}

async function readMedia(ai: InterviewerAi, text: string, media: EventMedia[]): Promise<MediaRead> {
  const started = Date.now();
  const images = media.filter(isImage);
  const audios = media.filter(isAudio);
  const errors: string[] = [];
  const summaries: string[] = [];
  const transcripts: string[] = [];
  let model: string | null = null;

  if (images.length > 0) {
    model = "describeImage";
    for (const image of images) {
      try {
        const described = await ai.describeImage(image.url, VISION_PROMPT);
        if (described.summary.trim()) summaries.push(described.summary);
        else errors.push("vision_failed:empty");
      } catch (error) {
        errors.push(mediaError("vision", error));
      }
    }
  }

  if (audios.length > 0) {
    model = model ? `${model}+transcribe` : "transcribe";
    for (const clip of audios) {
      try {
        const transcript = await ai.transcribe(clip.url);
        if (transcript.trim()) transcripts.push(transcript);
        else errors.push("transcription_failed:empty");
      } catch (error) {
        errors.push(mediaError("transcription", error));
      }
    }
  }

  const vision = summaries.length > 0 ? summaries.join(" ") : null;
  const transcript = transcripts.join(" ");
  const mediaReads = summaries.length + transcripts.length;
  let mediaFailure: MediaRead["mediaFailure"] = null;
  if ((images.length > 0 || audios.length > 0) && mediaReads === 0) {
    if (images.length > 0 && audios.length > 0) mediaFailure = "media";
    else mediaFailure = images.length > 0 ? "photo" : "voice";
  }

  const source: WishSource = summaries.length > 0 ? "photo" : transcripts.length > 0 ? "voice" : "text";
  const corpus = [text, vision, transcript].filter((part) => part && part.trim()).join("\n");
  return { corpus, source, vision, model, latencyMs: Date.now() - started, errors, mediaFailure };
}

export function createInterviewer(options: InterviewerOptions = {}) {
  const ai = options.ai ?? defaultAi;
  const send = options.deliver ?? deliverStub;
  const reply = options.reply ?? ((input: ReplyRequest) => replyViaAdapter(input));
  const client = () => options.client ?? getDatabaseClient();

  async function speak(draft: string): Promise<{ text: string; telemetry: ReplyTelemetry | null }> {
    try {
      const result = await reply({
        system: interviewerSystemPrompt(),
        messages: [
          {
            role: "user",
            content: `Write the next Interviewer text. Keep this meaning.\nDraft: ${draft}`
          }
        ],
        maxTokens: 120
      });
      const polished = enforceMessageRules(result.text);
      if (preservesCriticalMeaning(draft, polished)) return { text: polished, telemetry: result.telemetry };
      return { text: draft, telemetry: result.telemetry };
    } catch {
      return { text: draft, telemetry: null };
    }
  }

  async function spokenIntents(
    gameId: string,
    chatId: string,
    playerId: string,
    drafts: Array<{ purpose: string; text: string }>,
    forbidden: string[]
  ): Promise<{ intents: OutboundIntent[]; telemetry: ReplyTelemetry | null }> {
    const intents: OutboundIntent[] = [];
    let telemetry: ReplyTelemetry | null = null;
    for (const draft of drafts) {
      const spoken = await speak(draft.text);
      telemetry = spoken.telemetry ?? telemetry;
      intents.push(intentFor(gameId, chatId, playerId, draft.purpose, spoken.text, forbidden));
    }
    return { intents, telemetry };
  }

  return {
    async startInterview(gameId: string, playerId: string): Promise<OutboundIntent[]> {
      const db = client();
      const player = await requirePlayer(db, gameId, playerId);
      if (player.state === "LEFT") {
        await recordRun(db, gameId, playerId, "skipped=left", null, null, null);
        return [];
      }

      const chatId = requireChat(player);
      const existing = await latestWish(db, gameId, playerId);
      const complete = existing ? isInterviewComplete(factsFromWish(existing)) : false;
      const forbidden = await forbiddenNames(db, gameId, playerId);
      const copies = openingCopy(complete);
      const purposes = complete ? ["ready"] : ["intro", "ask"];
      const spoken = await spokenIntents(
        gameId,
        chatId,
        playerId,
        copies.map((text, index) => ({ purpose: purposes[index] ?? "ask", text })),
        forbidden
      );

      await send(spoken.intents);
      await recordRun(
        db,
        gameId,
        playerId,
        `intents=${spoken.intents.length} complete=${complete} ${telemetrySummary(spoken.telemetry)}`,
        spoken.telemetry?.model ?? null,
        spoken.telemetry?.latencyMs ?? null,
        null
      );
      return spoken.intents;
    },

    async handleDm(gameId: string, playerId: string, text: string, media: EventMedia[]): Promise<InterviewTurn> {
      const db = client();
      const player = await requirePlayer(db, gameId, playerId);
      const chatId = requireChat(player);
      const forbidden = await forbiddenNames(db, gameId, playerId);
      const existing = await latestWish(db, gameId, playerId);

      if (player.state === "LEFT" || isOptOut(text)) {
        if (player.state !== "LEFT") await players.update(player.id, { state: "LEFT" }, db);
        const profile =
          existing ?? (await saveFacts(db, gameId, playerId, null, emptyFacts(), "text", null));
        const spoken =
          player.state === "LEFT" && !isOptOut(text)
            ? { intents: [], telemetry: null }
            : await spokenIntents(
                gameId,
                chatId,
                playerId,
                [{ purpose: "optout", text: optOutCopy() }],
                forbidden
              );
        await send(spoken.intents);
        await recordRun(
          db,
          gameId,
          playerId,
          `opt_out=true ${telemetrySummary(spoken.telemetry)}`,
          spoken.telemetry?.model ?? null,
          spoken.telemetry?.latencyMs ?? null,
          null
        );
        return { profile, intents: spoken.intents };
      }

      const read = await readMedia(ai, text, media);
      const current = existing ? factsFromWish(existing) : emptyFacts();
      const pending = isInterviewComplete(current) ? null : nextTopic(current);
      const incoming = extractWishFacts(read.corpus, pending);
      const merged = mergeFacts(current, incoming);
      const profile = await saveFacts(db, gameId, playerId, existing, merged, read.source, read.vision);

      if (
        isInterviewComplete(merged) &&
        (player.state === "JOINED" || player.state === "CONSENTED" || player.state === "INTERVIEWED")
      ) {
        await players.update(player.id, { state: "INTERVIEWED" }, db);
      }

      const topic = nextTopic(merged);
      const wasComplete = existing ? isInterviewComplete(factsFromWish(existing)) : false;
      const copy = followUpCopy(topic, wasComplete, incoming, pending, read.mediaFailure);
      const spoken = await spokenIntents(
        gameId,
        chatId,
        playerId,
        [{ purpose: replyPurpose(text, media.map((item) => item.url)), text: copy }],
        forbidden
      );
      await send(spoken.intents);
      const visionNote = read.vision ? ` vision=${read.vision}` : "";
      const mediaNote = read.mediaFailure ? ` media_fallback=${read.mediaFailure}` : "";
      await recordRun(
        db,
        gameId,
        playerId,
        `source=${read.source} likes=${merged.likes.length} dislikes=${merged.dislikes.length}${visionNote}${mediaNote} ${telemetrySummary(spoken.telemetry)}`,
        spoken.telemetry?.model ?? read.model,
        spoken.telemetry?.latencyMs ?? read.latencyMs,
        read.errors.length > 0 ? read.errors.join(";") : null
      );
      return { profile, intents: spoken.intents };
    }
  };
}

const interviewer = createInterviewer();

export function startInterview(gameId: string, playerId: string): Promise<OutboundIntent[]> {
  return interviewer.startInterview(gameId, playerId);
}

export function handleDm(
  gameId: string,
  playerId: string,
  text: string,
  media: EventMedia[]
): Promise<InterviewTurn> {
  return interviewer.handleDm(gameId, playerId, text, media);
}
