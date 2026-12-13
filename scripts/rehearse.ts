/**
 * pnpm rehearse — scripted full-game rehearsal over the fake provider.
 *
 * Plays a complete game: host + 5 guests, one STOP, one late joiner refused,
 * a wishlist update forwarded after the draw, host CLOSE -> FINISHED.
 * Prints the whole conversation as a transcript and writes docs/REHEARSAL.md.
 *
 * The rehearsal runs against the production-path quality-harness binding
 * (tests/harness/binding.ts): FakeDatabaseClient -> PostgresConversationStore
 * -> the real conversation engine -> the durable webhook/job/outbox path ->
 * the fake provider, with MESSAGING_PROVIDER=fake and no AI key. The
 * transcript format and assertions do not change.
 *
 * All phone numbers use the fictional +1555 range.
 */
import "./server-only-shim";
import { writeFileSync } from "node:fs";
import { createWorld, inboundEvent } from "../tests/harness/binding";

interface TranscriptLine {
  direction: "in" | "out";
  handle: string;
  text: string;
}

const transcript: TranscriptLine[] = [];
const failures: string[] = [];
let assertionCount = 0;

function check(label: string, condition: boolean): void {
  assertionCount += 1;
  if (condition) {
    console.log(`  ✓ ${label}`);
  } else {
    failures.push(label);
    console.error(`  ✗ FAILED: ${label}`);
  }
}

async function main(): Promise<void> {
  const world = createWorld({ seed: 20261225 });
  let cursor = 0;

  async function text(from: string, body: string): Promise<void> {
    transcript.push({ direction: "in", handle: from, text: body });
    await world.intake.accept(inboundEvent(from, body));
    for (; cursor < world.provider.sent.length; cursor += 1) {
      const sent = world.provider.sent[cursor];
      transcript.push({ direction: "out", handle: sent.to, text: sent.text });
    }
  }

  const HOST = "+15550000001";
  const BELLE = "+15550000002"; // +44-style GBP test uses host; keep +1 for USD
  const CHRIS = "+15550000003";
  const DANA = "+15550000004";
  const ELI = "+15550000005";
  const FREYA = "+15550000006";
  const LATE = "+15550000007";

  console.log("\n--- Act 1: the game opens ---");
  await text(HOST, "JOIN");
  const games = world.engine.allGames();
  check("one game created", games.length === 1);
  const code = games[0]?.code ?? "??????";
  check("game code is 6 characters", /^[A-Z2-9]{6}$/.test(code));
  check("game is OPEN", games[0]?.state === "OPEN");

  await text(HOST, "Holly");
  await text(HOST, "BUDGET 20");
  const gameAfterBudget = world.engine.gameByCode(code);
  check(
    "budget stored with inferred currency (USD for +1)",
    gameAfterBudget?.budgetAmount === 20 && gameAfterBudget?.budgetCurrency === "USD"
  );

  console.log("\n--- Act 2: five guests join ---");
  await text(BELLE, `JOIN ${code}`);
  await text(BELLE, "Belle");
  await text(BELLE, "a woolly scarf"); // open wishlist prompt — free text becomes a wish
  await text(CHRIS, `JOIN ${code}`);
  await text(CHRIS, "Chris");
  await text(CHRIS, "WISH a chess set");
  await text(DANA, `JOIN ${code}`);
  await text(DANA, "Dana");
  await text(DANA, "WISH a sourdough starter kit");
  await text(ELI, `JOIN ${code}`);
  await text(ELI, "Eli");
  await text(FREYA, `JOIN ${code}`);
  await text(FREYA, "Freya");
  await text(FREYA, "WISH noise-cancelling headphones");

  const players = world.engine.gameByCode(code)?.players ?? [];
  check("6 active players (host + 5 guests)", players.filter((p) => p.state === "active").length === 6);
  check("everyone is named", players.every((p) => p.name !== null));

  await text(HOST, "EXCLUDE Belle Chris");
  const exclusions = world.engine.gameByCode(code)?.exclusions ?? [];
  check("Belle/Chris exclusion stored symmetrically", exclusions.some((pair) => [pair.first, pair.second].sort().join("/") === "Belle/Chris"));

  console.log("\n--- Act 3: one player opts out ---");
  await text(ELI, "STOP");
  check("Eli is globally opted out", world.engine.isOptedOut(ELI));
  check(
    "Eli remains a member but is not drawn while opted out",
    world.engine.gameByCode(code)?.players.find((p) => p.handle === ELI)?.state === "active"
  );
  const sentAfterStop = world.provider.sent.length;
  await text(ELI, "hi, are you there?");
  check(
    "opted-out number receives nothing further",
    world.provider.sent.slice(sentAfterStop).every((m) => m.to !== ELI)
  );

  console.log("\n--- Act 4: the draw ---");
  await text(HOST, "go ahead");
  const drawn = world.engine.gameByCode(code);
  check("game is DRAWN", drawn?.state === "DRAWN");
  check("5 assignments (Eli opted out)", drawn?.assignments.length === 5);
  check(
    "nobody draws themselves",
    (drawn?.assignments ?? []).every((a) => a.giver !== a.receiver)
  );
  check(
    "Eli is nobody's giver or receiver",
    (drawn?.assignments ?? []).every((a) => a.giver !== ELI && a.receiver !== ELI)
  );
  const belleHandle = players.find((player) => player.name === "Belle")?.handle;
  const chrisHandle = players.find((player) => player.name === "Chris")?.handle;
  check(
    "Belle and Chris are not paired in either direction",
    Boolean(belleHandle && chrisHandle) && (drawn?.assignments ?? []).every((a) => new Set([a.giver, a.receiver]).size === 2 && !(new Set([a.giver, a.receiver]).has(belleHandle ?? "") && new Set([a.giver, a.receiver]).has(chrisHandle ?? "")))
  );
  for (const player of [HOST, BELLE, CHRIS, DANA, FREYA]) {
    const dms = world.provider.sent.filter(
      (m) => m.to === player && m.text.startsWith("You're buying for")
    );
    check(`${player} received exactly one assignment DM`, dms.length === 1);
  }

  console.log("\n--- Act 5: late joiner refused ---");
  await text(LATE, `JOIN ${code}`);
  check(
    "late joiner is not in the game",
    world.engine.gameByCode(code)?.players.find((p) => p.handle === LATE) === undefined
  );
  check(
    "late joiner got a refusal",
    world.provider.sent.some((m) => m.to === LATE && m.text.includes("already drawn"))
  );

  console.log("\n--- Act 6: wishlist update after the draw ---");
  await text(BELLE, "WISH actually, a red woolly scarf");
  const bellePair = drawn?.assignments.find((a) => a.receiver === BELLE);
  const giverOfBelle = bellePair?.giver;
  check("Belle has a giver", giverOfBelle !== undefined);
  const forward = world.provider.sent.filter(
    (m) => m.to === giverOfBelle && m.text.includes("red woolly scarf")
  );
  check("wishlist update forwarded to Belle's giver", forward.length === 1);
  const leak = world.provider.sent.filter(
    (m) => m.text.includes("red woolly scarf") && m.to !== giverOfBelle && m.to !== BELLE
  );
  check("wishlist update leaked to nobody else", leak.length === 0);

  console.log("\n--- Act 7: the exchange happens, game closes ---");
  await text(HOST, "CLOSE");
  check("game is FINISHED", world.engine.gameByCode(code)?.state === "FINISHED");

  // ----- transcript -------------------------------------------------------
  const lines: string[] = [
    "# Rehearsal transcript",
    "",
    "Generated by `pnpm rehearse` against the quality-harness binding with the",
    "fake provider, no AI key, fictional +1555 numbers only. The world is seeded",
    "(seed 20261225), so this transcript is byte-identical across runs.",
    "",
    "```"
  ];
  for (const line of transcript) {
    const arrow = line.direction === "in" ? "->" : "<-";
    lines.push(`${line.handle} ${arrow} ${line.text}`);
  }
  lines.push("```", "");
  lines.push(
    `Assertions: ${failures.length === 0 ? `all ${assertionCount} passed` : `${failures.length} of ${assertionCount} FAILED`}.`
  );
  writeFileSync("docs/REHEARSAL.md", lines.join("\n"));

  console.log(`\nTranscript: ${transcript.length} messages, written to docs/REHEARSAL.md`);
  console.log(`Assertions: ${assertionCount - failures.length}/${assertionCount} passed.`);
  if (failures.length > 0) {
    console.error(`\n${failures.length} rehearsal assertion(s) failed.`);
    process.exit(1);
  }
  console.log("Rehearsal passed.\n");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
