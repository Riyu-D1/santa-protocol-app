"use client";

import { motion, useReducedMotion } from "motion/react";

const beats = [
  { id: "join", kind: "out" as const, text: "JOIN" },
  {
    id: "welcome",
    kind: "in" as const,
    from: "Conductor",
    text: "Merry, you're hosting Secret Santa MOCK. Friends text JOIN MOCK."
  },
  { id: "friends", kind: "note" as const, text: "Friends joined the round." },
  {
    id: "group",
    kind: "in" as const,
    from: "Conductor",
    text: "The jolly crew is assembled. The group chat is open."
  },
  {
    id: "ideas",
    kind: "in" as const,
    from: "Gift Scout",
    text: "Three cosy ideas, all under the budget."
  },
  {
    id: "reveal",
    kind: "in" as const,
    from: "Santa",
    text: "Ho ho ho. Matches are out — privately."
  }
];

const ease = [0.22, 1, 0.36, 1] as const;

export function LandingPhoneMock() {
  const reduce = useReducedMotion();

  return (
    <figure className="mx-auto w-full max-w-[300px]">
      <div
        className="landing-phone"
        role="img"
        aria-label="Illustration. MOCK thread: you text JOIN, the Conductor welcomes you with game code MOCK, friends join, the group chat opens, Gift Scout sends ideas, then Santa reveals. No pairs are shown."
      >
        <div className="landing-phone-screen flex flex-col">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <span className="font-doto text-sm font-medium leading-none">Santa</span>
            <span className="rounded-full border border-line px-2 py-1 font-mono text-[11px] font-medium uppercase tracking-[0.05em] text-[#444444]">
              Mock
            </span>
          </div>
          <div className="flex flex-1 flex-col justify-end gap-2 px-3 py-4">
            {beats.map((beat, index) => (
              <motion.div
                key={beat.id}
                className="landing-beat"
                data-testid={beat.id === "reveal" ? "thread-reveal" : undefined}
                initial={reduce ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={
                  reduce
                    ? { duration: 0 }
                    : { delay: 0.1 + index * 0.18, duration: 0.28, ease }
                }
              >
                <Beat beat={beat} />
              </motion.div>
            ))}
          </div>
        </div>
      </div>
      <figcaption className="mt-3 text-center text-sm leading-5 text-[#595959]">Illustration</figcaption>
    </figure>
  );
}

function Beat({ beat }: { beat: (typeof beats)[number] }) {
  if (beat.kind === "note") {
    return (
      <p className="text-center font-mono text-xs font-medium uppercase tracking-[0.04em] text-[#444444]">{beat.text}</p>
    );
  }

  if (beat.kind === "out") {
    return (
      <p className="landing-bubble-out ml-auto max-w-[78%] px-4 py-3 text-base leading-6">{beat.text}</p>
    );
  }

  return (
    <div className="max-w-[92%]">
      <p className="mb-1 font-mono text-[11px] font-medium uppercase tracking-[0.05em] text-[#444444]">{beat.from}</p>
      <p className="landing-bubble-in px-4 py-3 text-base leading-6">{beat.text}</p>
    </div>
  );
}
