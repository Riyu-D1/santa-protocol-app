const bubbles = [
  { kind: "out" as const, text: "JOIN" },
  { kind: "meta" as const, text: "Santa Protocol · Conductor" },
  { kind: "in" as const, text: "Right, you're in. Budget poll is up." },
  { kind: "poll" as const, text: "What shall we spend?" },
  { kind: "in" as const, text: "Your person arrives in a private message. The group stays in the dark." }
];

export function LandingPhoneMock() {
  return (
    <div
      className="landing-phone mx-auto"
      role="img"
      aria-label="MOCK example thread. You text JOIN, the Conductor confirms, then a budget poll appears. No pairs are shown."
    >
      <div className="landing-phone-screen flex flex-col">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <span className="font-doto text-sm font-medium leading-none">18:04</span>
          <span className="rounded-full border border-line px-2 py-1 font-mono text-[11px] font-medium uppercase tracking-[0.05em] text-grey">
            Mock
          </span>
        </div>
        <div className="flex flex-1 flex-col gap-2 px-3 py-4" aria-hidden="true">
          {bubbles.map((bubble) => {
            if (bubble.kind === "meta") {
              return (
                <p key={bubble.text} className="landing-bubble font-mono text-xs uppercase tracking-[0.04em] text-grey">
                  {bubble.text}
                </p>
              );
            }
            if (bubble.kind === "out") {
              return (
                <p key={bubble.text} className="landing-bubble landing-bubble-out max-w-[78%] px-4 py-3 text-base leading-6">
                  {bubble.text}
                </p>
              );
            }
            if (bubble.kind === "poll") {
              return (
                <div key={bubble.text} className="landing-bubble landing-poll max-w-[92%] px-4 py-3">
                  <p className="text-base leading-6">{bubble.text}</p>
                  <ul className="mt-3 divide-y divide-line border-t border-line">
                    {["£15", "£25", "£40"].map((option) => (
                      <li key={option} className="py-2 font-doto text-lg font-medium leading-none">
                        {option}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            }
            return (
              <p key={bubble.text} className="landing-bubble landing-bubble-in max-w-[92%] px-4 py-3 text-base leading-6">
                {bubble.text}
              </p>
            );
          })}
        </div>
      </div>
    </div>
  );
}
