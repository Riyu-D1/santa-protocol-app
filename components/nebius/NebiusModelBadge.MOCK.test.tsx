import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NebiusModelBadge } from "./NebiusModelBadge";

describe("NebiusModelBadge", () => {
  it("renders the model, latency and tok/s it is given", () => {
    const fast = renderToStaticMarkup(
      <NebiusModelBadge
        telemetry={{ provider: "nebius", model: "MOCK/nebius-fast", latencyMs: 180, tokensPerSec: 44.4 }}
      />
    );
    expect(fast).toContain("MOCK/nebius-fast | 180 ms | 44.4 tok/s");
    expect(fast).toContain("open model on Nebius");

    const slow = renderToStaticMarkup(
      <NebiusModelBadge
        telemetry={{ provider: "openai-fallback", model: "MOCK/openai-fallback", latency_ms: 900, tokens_per_sec: 12.5 }}
      />
    );
    expect(slow).toContain("MOCK/openai-fallback | 900 ms | 12.5 tok/s");
    expect(slow).toContain("OpenAI fallback");
    expect(slow).not.toContain("180 ms");
    expect(slow).not.toContain("open model on Nebius");
  });

  it("renders nothing when there is no measured reply", () => {
    expect(renderToStaticMarkup(<NebiusModelBadge telemetry={null} />)).toBe("");
    expect(renderToStaticMarkup(<NebiusModelBadge telemetry={{ model: "MOCK/nebius-fast" }} />)).toBe("");
  });
});
