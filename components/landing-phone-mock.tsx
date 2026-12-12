"use client";

import { motion, useReducedMotion } from "motion/react";

const beats = [
  { id: "join", kind: "out" as const, text: "JOIN" },
  {
    id: "welcome",
    kind: "in" as const,
    from: "Conductor",
    text: "You're hosting Secret Santa MOCK. Friends text JOIN MOCK."
  },
  { id: "friends", kind: "note" as const, text: "Friends joined the round." },
  {
    id: "group",
    kind: "in" as const,
    from: "Conductor",
    text: "Crew assembled. The group chat is open."
  },
  {
    id: "ideas",
    kind: "in" as const,
    from: "Gift Scout",
    text: "Three ideas under the budget."
  },
  {
    id: "reveal",
    kind: "in" as const,
    from: "Santa",
    text: "Ho ho. The truth is out. 🎅"
  }
];

const ease = [0.22, 1, 0.36, 1] as const;

export function LandingPhoneMock() {
  const reduce = useReducedMotion();

  return (
    <div className="mx-auto w-full max-w-[320px] rounded-card border border-line bg-snow p-3">
      {/* Lights. Three static bulbs above the phone. */}
      <div className="mb-3 flex items-center justify-center gap-3" aria-hidden="true">
        <span className="size-2 rounded-full bg-red-signal" />
        <span className="size-2 rounded-full bg-snow" />
        <span className="size-2 rounded-full bg-red-signal" />
      </div>
      <figure className="mx-auto w-full max-w-[300px]">
        <div
          className="landing-phone"
          role="img"
          aria-label="Illustration. MOCK thread: you text JOIN, the Conductor welcomes you with game code MOCK, friends join, the group chat opens, Gift Scout sends ideas, then Santa reveals. No pairs are shown."
        >
          <div className="landing-phone-screen flex flex-col">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <span className="font-doto text-sm font-medium leading-none">Santa</span>
              <span className="rounded-full border border-line px-2 py-1 font-mono text-[11px] font-medium uppercase tracking-[0.05em] text-grey">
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
                      : { delay: 0.2 + index * 0.48, duration: 0.4, ease }
                  }
                >
                  <Beat beat={beat} />
                </motion.div>
              ))}
            </div>
          </div>
        </div>
        <figcaption className="mt-3 text-center text-sm leading-5 text-grey">Illustration</figcaption>
      </figure>
    </div>
  );
}

function Beat({ beat }: { beat: (typeof beats)[number] }) {
  if (beat.kind === "note") {
    return (
      <p className="text-center font-mono text-xs font-medium uppercase tracking-[0.04em] text-grey">{beat.text}</p>
    );
  }

  if (beat.kind === "out") {
    return (
      <p className="landing-bubble-out ml-auto max-w-[78%] px-4 py-3 text-base leading-6">{beat.text}</p>
    );
  }

  return (
    <div className="max-w-[92%]">
      <p className="mb-1 font-mono text-[11px] font-medium uppercase tracking-[0.05em] text-grey">{beat.from}</p>
      <p className="landing-bubble-in px-4 py-3 text-base leading-6">{beat.text}</p>
    </div>
  );
}
