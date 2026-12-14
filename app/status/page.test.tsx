import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import StatusPage from "./page";

describe("/status", () => {
  it("shows em dashes instead of zero counts when the database is unavailable", async () => {
    // NODE_ENV=test selects the supabase backend, which fails closed with no
    // credentials, so this exercises the unavailable path.
    const markup = renderToStaticMarkup(await StatusPage());
    expect(markup).toContain("unavailable");
    expect(markup).toContain("Counts cannot be read.");
    expect(markup).not.toContain("not real user metrics");
    expect(markup).toContain("—");
    expect(markup).not.toMatch(/games[^-—]*>\s*0\s*</);
  });
});
