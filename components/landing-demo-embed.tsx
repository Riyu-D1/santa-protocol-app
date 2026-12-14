"use client";

import { useState } from "react";

/**
 * Lazy embedded preview of the MOCK live board.
 *
 * The iframe only loads when it nears the viewport (native lazy loading) or
 * when the visitor taps the poster, whichever comes first — the WebGL board is
 * heavy, so nothing is downloaded for people who never scroll here. The board
 * itself is the read-only public view: masked numbers, no pairs.
 */
export function LandingDemoEmbed() {
  const [activated, setActivated] = useState(false);

  return (
    <div className="mt-8">
      <div className="relative overflow-hidden rounded-card border border-line bg-paper">
        {activated ? (
          <iframe
            src="/live/MOCK"
            title="Live demo board showing a MOCK Secret Santa game in the elf workshop"
            loading="lazy"
            className="aspect-[4/3] w-full sm:aspect-[16/9]"
            tabIndex={-1}
          />
        ) : (
          <button
            type="button"
            data-testid="demo-embed-load"
            onClick={() => setActivated(true)}
            className="landing-link flex aspect-[4/3] w-full flex-col items-center justify-center gap-3 bg-paper px-6 text-center sm:aspect-[16/9]"
          >
            <span className="size-2.5 rounded-full bg-red-signal" aria-hidden="true" />
            <span className="text-lg font-medium tracking-[-0.02em] text-ink">Load the live demo board</span>
            <span className="max-w-sm text-sm leading-6 text-grey">
              The elves play a MOCK game in the workshop, live in your browser. Loads the 3D scene, so it stays asleep
              until you ask for it.
            </span>
          </button>
        )}
      </div>
      <p className="mt-2 font-mono text-xs font-medium uppercase tracking-[0.05em] text-red-deep">
        MOCK data, not a real game
      </p>
    </div>
  );
}
