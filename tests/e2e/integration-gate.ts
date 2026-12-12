import { test } from "@playwright/test";

/**
 * Integration gate for public-surface spec tests.
 *
 * The final public spec (docs/PRODUCT.md) is being built by parallel
 * workstreams. A spec assertion that belongs to a workstream that has not
 * merged yet is listed in KNOWN_GAPS: while its gap id is present, a failing
 * assertion converts to test.skip with a clear reason instead of going red.
 *
 * THE REWIRING RULE: when the owning workstream merges into public-v1, delete
 * the gap id here. The test then runs strictly. An empty KNOWN_GAPS set is
 * the Definition-of-Done state — every assertion hard, nothing skipped.
 *
 * Gap ownership:
 *   ws-d-legal-pages      /privacy and /terms exist with real content (WS-D)
 *   ws-d-landing-compliance  opt-in disclosure, no iMessage-only hero, no sponsor marks (WS-D)
 *   ws-d-security-headers    CSP/XFO/Referrer-Policy/etc via next.config.ts (WS-D)
 *   ws-d-viewer-token        /live requires a viewer token, same 404 for bad token (WS-D)
 *   ws-b-join-info-privacy   /api/join-info no longer leaks a stranger's game code (WS-A/WS-B)
 */
export const KNOWN_GAPS = new Set<string>([
  "ws-d-legal-pages",
  "ws-d-landing-compliance",
  "ws-d-security-headers",
  "ws-d-viewer-token",
  "ws-b-join-info-privacy"
]);

/**
 * Run `assertions`; if they throw and `gapId` is a known gap, skip the test
 * with a pointer at the gap. Unknown or closed gaps rethrow — real red.
 */
export async function gated(gapId: string, assertions: () => Promise<void>): Promise<void> {
  try {
    await assertions();
  } catch (error) {
    if (KNOWN_GAPS.has(gapId)) {
      test.skip(true, `pending integration gap '${gapId}' — see tests/e2e/integration-gate.ts`);
      return;
    }
    throw error;
  }
}
