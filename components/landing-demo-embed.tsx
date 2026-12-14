"use client";

import { useEffect, useRef, useState } from "react";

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
  const frame = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = frame.current;
    if (!element || activated) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setActivated(true);
          observer.disconnect();
        }
      },
      { rootMargin: "360px" }
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [activated]);

  return (
    <div className="mt-8">
      <div ref={frame} className="relative overflow-hidden rounded-card border border-line bg-paper">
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
            className="landing-link relative flex aspect-[4/3] w-full flex-col items-center justify-end gap-3 overflow-hidden bg-paper px-6 pb-8 text-center sm:aspect-[16/9]"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/workshop-preview.webp" alt="" className="absolute inset-0 h-full w-full object-cover" />
            <span className="absolute inset-0 bg-gradient-to-t from-paper via-paper/35 to-transparent" aria-hidden="true" />
            <span className="relative rounded-full bg-red-signal px-4 py-2 text-sm font-medium text-snow">
              Loading the live workshop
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
